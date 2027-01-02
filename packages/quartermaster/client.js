// Quartermaster 0.5.0 — Marinara Engine roleplay-tracker capability (single-file client bundle)
// Built from packages/quartermaster/src (13 modules) by scripts/build-quartermaster-package.mjs. Do not edit; edit src/ and rebuild.
(() => {
"use strict";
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

// ===== 00-api.js =====
// Quartermaster — client-side fetch helpers for the package's own privileged
// routes (server.mjs). QM is the shared namespace concatenated files use to
// talk to each other, the way Beholder's src/*.js share BH.

const QM = {};

const QM_UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

// ponytail: every package route sits behind the Engine's privileged gate, so a
// session from another device needs the admin secret the Engine's own client
// keeps under this localStorage key (loopback is exempt, which is why this went
// unnoticed). Same approach as Memory Nag and Relationship Tracker; replace
// with a host-provided fetch if the Engine ever adds one.
function qmAdminSecret() {
  try {
    return localStorage.getItem("marinara_admin_secret")?.trim() || "";
  } catch {
    return "";
  }
}

// CSRF marker sent explicitly rather than relying on the Engine's global fetch shim.
function qmAuthHeaders(method) {
  const headers = {};
  if (QM_UNSAFE_METHODS.has(method)) headers["x-marinara-csrf"] = "1";
  const secret = qmAdminSecret();
  if (secret) headers["X-Admin-Secret"] = secret;
  return headers;
}

// Turns the gate's refusal into a step the user can take on this device.
// Wording matches Relationship Tracker, Noodle and Slurp (#1136).
function qmResponseError(response, body) {
  const message = body && typeof body.error === "string" ? body.error : "";
  if (response.status === 403 && /admin.secret/i.test(message)) {
    return /X-Admin-Secret/.test(message) && qmAdminSecret()
      ? "The admin secret saved on this device does not match the Engine's ADMIN_SECRET. Enter the same value in Settings → Advanced → Admin access."
      : "Marinara Engine blocked Quartermaster because this device has no admin secret. Set ADMIN_SECRET in the Engine's .env file if it is not set yet, then enter the same value in Settings → Advanced → Admin access.";
  }
  return message || `Request failed (${response.status})`;
}

async function qmRequest(path, options) {
  const method = (options && options.method) || "GET";
  // Only set Content-Type when there's actually a JSON body — Fastify's body
  // parser rejects a bodyless request (GET/DELETE) that still declares
  // application/json with "Body cannot be empty when content-type is set to
  // 'application/json'".
  const headers = qmAuthHeaders(method);
  if (options && options.body) headers["Content-Type"] = "application/json";
  const response = await fetch(`/api/quartermaster${path}`, { ...options, headers, credentials: "same-origin" });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    // status and body let a caller read an answer it expects, like resolvePending's 409.
    throw Object.assign(new Error(qmResponseError(response, body)), { status: response.status, body });
  }
  return body;
}

QM.listItems = (chatId, ownerId) =>
  qmRequest(`/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(ownerId)}`, { method: "GET" });

QM.addItem = (chatId, ownerId, item) =>
  qmRequest(`/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(ownerId)}/items`, {
    method: "POST",
    body: JSON.stringify(item),
  });

QM.updateItem = (chatId, ownerId, itemId, patch) =>
  qmRequest(
    `/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(ownerId)}/items/${encodeURIComponent(itemId)}`,
    { method: "PATCH", body: JSON.stringify(patch) },
  );

QM.deleteItem = (chatId, ownerId, itemId) =>
  qmRequest(
    `/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(ownerId)}/items/${encodeURIComponent(itemId)}`,
    { method: "DELETE" },
  );

QM.createOutfit = (chatId, ownerId, outfit) =>
  qmRequest(`/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(ownerId)}/outfits`, {
    method: "POST",
    body: JSON.stringify(outfit),
  });

QM.updateOutfit = (chatId, ownerId, outfitId, patch) =>
  qmRequest(
    `/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(ownerId)}/outfits/${encodeURIComponent(outfitId)}`,
    { method: "PATCH", body: JSON.stringify(patch) },
  );

QM.equipOutfit = (chatId, ownerId, outfitId) =>
  qmRequest(
    `/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(ownerId)}/outfits/${encodeURIComponent(outfitId)}/equip`,
    { method: "POST", body: "{}" },
  );

QM.deleteOutfit = (chatId, ownerId, outfitId) =>
  qmRequest(
    `/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(ownerId)}/outfits/${encodeURIComponent(outfitId)}`,
    { method: "DELETE" },
  );

// The host's Settings > Advanced > Message Tools > Debug Mode toggle isn't
// exposed through capabilityProps for this package's slots (confirmed live:
// a mounted element's own capabilityProps carries chatId/chatMode/
// mobileCompact/trackerRetryBusy/lockMode/toolbarButtonClass/localization --
// no debugMode field at all, unlike whatever slot type noodle/slurp use).
// The host does persist it to localStorage under its own Zustand store key
// ("marinara-engine-ui", `UI_PERSISTENCE.name` in the Engine's
// packages/client/src/lib/ui-persistence.ts), which a same-origin package script can read
// directly -- confirmed live to reflect the real toggle state. Read fresh at
// request time (not cached) since the user can flip the toggle while a
// builder modal is already open. Not a documented package API, just the
// only mechanism that actually works for these slots -- could break if the
// Engine ever renames this store's persist key.
function qmReadHostDebugMode() {
  try {
    return JSON.parse(localStorage.getItem("marinara-engine-ui"))?.state?.debugMode === true;
  } catch {
    return false;
  }
}

// Build Wardrobe: a one-shot generation call, no write. Returns { proposal }.
QM.generateWardrobe = (chatId, ownerId, direction, includePersonaContext) =>
  qmRequest(`/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(ownerId)}/wardrobe/generate`, {
    method: "POST",
    body: JSON.stringify({ direction, includePersonaContext, debugMode: qmReadHostDebugMode() }),
  });

// The separate confirm step that actually persists a previously-generated proposal.
// hiddenChoices: { [itemId]: { action: "overwrite" | "keep" | "skip", show } }
// for the hidden items the proposal uses; any it leaves out are skipped.
QM.confirmWardrobe = (chatId, ownerId, proposal, hiddenChoices) =>
  qmRequest(`/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(ownerId)}/wardrobe/confirm`, {
    method: "POST",
    body: JSON.stringify({ proposal, hiddenChoices }),
  });

QM.updateSettings = (chatId, ownerId, settings) =>
  qmRequest(`/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(ownerId)}/settings`, {
    method: "PATCH",
    body: JSON.stringify(settings),
  });

QM.unequipAll = (chatId, ownerId) =>
  qmRequest(`/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(ownerId)}/unequip-all`, {
    method: "POST",
    body: "{}",
  });

// Reverts to the snapshot captured just before the last tracker-agent turn —
// see server.mjs's reconcileTrackerOutput/restore route for the single-level
// (not a full history) design.
QM.restoreInventory = (chatId, ownerId) =>
  qmRequest(`/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(ownerId)}/restore`, {
    method: "POST",
    body: "{}",
  });

// Settles one pending agent change to a hidden item: { ok, status, body }.
// A 409 resolves instead of throwing, since a stale change answers with the
// item's before/current/after for the user to compare (and a deleted item with
// gone); every other failure still throws.
QM.resolvePending = (chatId, ownerId, pendingId, decision) =>
  qmRequest(
    `/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(ownerId)}/pending/${encodeURIComponent(pendingId)}/resolve`,
    { method: "POST", body: JSON.stringify(decision) },
  ).then(
    (body) => ({ ok: true, status: 200, body }),
    (error) => {
      if (error.status !== 409) throw error;
      return { ok: false, status: 409, body: error.body };
    },
  );

// Pending changes the user has already been shown, so the popup only opens for new ones.
QM.markPendingSeen = (chatId, ownerId, ids) =>
  qmRequest(`/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(ownerId)}/pending/seen`, {
    method: "POST",
    body: JSON.stringify({ ids }),
  });

// Per-item undo from the Recent Changes view — see server.mjs's
// /revert-item route for the staleness guard (refuses rather than
// overwrites if the item changed again since the recorded turn).
QM.revertTrackerItem = (chatId, ownerId, itemId) =>
  qmRequest(`/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(ownerId)}/revert-item`, {
    method: "POST",
    body: JSON.stringify({ itemId }),
  });

// source: "uploaded" or "generated", shown as the image's label in the dock.
QM.uploadItemImage = (chatId, ownerId, itemId, imageDataUrl, source = "uploaded") =>
  qmRequest(
    `/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(ownerId)}/items/${encodeURIComponent(itemId)}/image`,
    {
      method: "POST",
      body: JSON.stringify({ imageDataUrl, source }),
    },
  );

// Generate Image: cheap prompt preview (no image-gen cost) + the paid
// generate call, for both items and outfits. Neither route saves anything --
// the caller feeds /generate's returned imageDataUrl into the EXISTING
// uploadItemImage/uploadOutfitPortrait above to actually persist it, exactly
// like a real upload.
QM.itemImagePromptPreview = (chatId, ownerId, itemId) =>
  qmRequest(
    `/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(ownerId)}/items/${encodeURIComponent(itemId)}/image/prompt-preview`,
    { method: "POST", body: "{}" },
  );

QM.generateItemImage = (chatId, ownerId, itemId, prompt) =>
  qmRequest(
    `/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(ownerId)}/items/${encodeURIComponent(itemId)}/image/generate`,
    { method: "POST", body: JSON.stringify({ prompt }) },
  );

QM.outfitPortraitPromptPreview = (chatId, ownerId, outfitId) =>
  qmRequest(
    `/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(ownerId)}/outfits/${encodeURIComponent(outfitId)}/portrait/prompt-preview`,
    { method: "POST", body: "{}" },
  );

QM.generateOutfitPortrait = (chatId, ownerId, outfitId, prompt) =>
  qmRequest(
    `/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(ownerId)}/outfits/${encodeURIComponent(outfitId)}/portrait/generate`,
    { method: "POST", body: JSON.stringify({ prompt }) },
  );

// Same-origin plain fetch straight at the Engine's own top-level route
// (/api/connections, with qmAuthHeaders), NOT qmRequest (that's scoped to
// /api/quartermaster/...): permissions gate what server.mjs itself can call,
// not what browser JS can fetch same-origin, so this needs no package
// permission. Filtered client-side the same way server.mjs's own
// resolveImageConnection filters server-side.
QM.listImageConnections = async () => {
  const response = await fetch("/api/connections", {
    headers: { ...qmAuthHeaders("GET"), Accept: "application/json" },
    credentials: "same-origin",
  });
  if (!response.ok) throw new Error(`Could not load connections (${response.status})`);
  const connections = await response.json();
  return Array.isArray(connections) ? connections.filter((c) => c && c.provider === "image_generation") : [];
};

QM.deleteItemImage = (chatId, ownerId, itemId) =>
  qmRequest(
    `/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(ownerId)}/items/${encodeURIComponent(itemId)}/image`,
    {
      method: "DELETE",
    },
  );

// Which file an item's image comes from: { file, source, savedFile,
// savedMissing, deletable } (server.mjs's image/info route).
QM.itemImageInfo = (chatId, ownerId, itemId) =>
  qmRequest(
    `/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(ownerId)}/items/${encodeURIComponent(itemId)}/image/info`,
    { method: "GET" },
  );

// Not a fetch — the <img src> URL. A 404 (no matching image, uploaded or
// pack) is handled by the caller's onerror, not here.
QM.itemImageUrl = (chatId, ownerId, itemId) =>
  `/api/quartermaster/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(ownerId)}/items/${encodeURIComponent(itemId)}/image`;

// Items confirmed to have no image (uploaded or pack), so repeated repaints
// of the same item — the dock/panel rebuild their DOM on every reflow, not
// just once — don't keep re-requesting (and re-404ing/re-logging) a URL
// already known to fail. Only a real 404 lands here (QM.setImageSrc tells it
// apart from a failed load). Session-lifetime only, not persisted: a page
// reload re-checks everything once, which is fine. Cleared for an item whenever
// its image may have changed (05-state.js's qmForgetItemImageAfter: upload,
// delete, unlink, rename), and entirely by Refresh Images or an Admin Secret
// change (qmSyncImageSecret).
QM._missingItemImageIds = new Set();

// Not a fetch — the <img src> URL for a slot's bundled generic artwork
// (server.mjs's SLOT_ICON_FILES). Not chat/owner-scoped — this is package
// content, not chat data. A 404 (unrecognized slot) is handled by the
// caller's onerror, same as itemImageUrl.
QM.slotIconUrl = (slot) => `/api/quartermaster/inventory/slot-icon/${encodeURIComponent(slot)}`;

QM.uploadOutfitPortrait = (chatId, ownerId, outfitId, imageDataUrl) =>
  qmRequest(
    `/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(ownerId)}/outfits/${encodeURIComponent(outfitId)}/portrait`,
    { method: "POST", body: JSON.stringify({ imageDataUrl }) },
  );

QM.deleteOutfitPortrait = (chatId, ownerId, outfitId) =>
  qmRequest(
    `/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(ownerId)}/outfits/${encodeURIComponent(outfitId)}/portrait`,
    { method: "DELETE" },
  );

// Not a fetch — just the <img src> URL. Callers append a cache-buster (the
// filename change already busts the browser cache; this is only relevant if
// callers ever hit this before the state refetch lands, which none do today,
// so plain is fine) only if they need to force a reload of the SAME filename.
QM.outfitPortraitUrl = (chatId, ownerId, outfitId) =>
  `/api/quartermaster/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(ownerId)}/outfits/${encodeURIComponent(outfitId)}/portrait`;

// Our own image URLs load through fetch into a session cache of object URLs,
// shared by every element showing that image: the dock rebuilds its lists on
// every repaint, so loading per element would refetch everything each time.
// fetch also sends a saved X-Admin-Secret (an <img src> can't), and tells a
// real "no image" (404) apart from a dropped connection or server error. A
// plain <img src> can't: any failure looked like "no image" and hid the item's
// picture for the rest of the session (#1697).
//
// Entry status: "loading", "ok", "missing" (a confirmed 404, like
// _missingItemImageIds) or "failed" (refused secret, server or network error).
// Both failures stay cached so repaints don't refetch them; reopening the dock
// retries "failed" ones, and Refresh Images or a secret change retries all.
// The cache is our only cache (no-store), so a cleared entry never comes back
// from the browser's HTTP cache, where portraits are marked immutable.
const qmImageCache = new Map();
// img -> the cache entry it last asked for, so only its latest request applies.
const qmImageTargets = new WeakMap();
let qmImageCacheSecret; // undefined until the first image request

// ponytail: a retired object URL is revoked after a delay instead of tracking
// every element using it. An image already on screen keeps its decoded
// picture; the delay covers one that was still loading it.
function qmRetireImage(entry) {
  const objectUrl = entry.objectUrl;
  if (objectUrl) setTimeout(() => URL.revokeObjectURL(objectUrl), 30000);
}

QM.forgetImage = (url) => {
  const entry = qmImageCache.get(url);
  if (!entry) return;
  qmImageCache.delete(url);
  qmRetireImage(entry);
};

QM.clearImageCache = () => {
  for (const entry of qmImageCache.values()) qmRetireImage(entry);
  qmImageCache.clear();
};

// A new or removed secret can fix (or cause) refused requests, so everything,
// including items remembered as having no image, gets a fresh try.
function qmSyncImageSecret(secret) {
  if (qmImageCacheSecret === undefined) qmImageCacheSecret = secret;
  if (secret === qmImageCacheSecret) return;
  qmImageCacheSecret = secret;
  QM.clearImageCache();
  QM._missingItemImageIds.clear();
}

QM.retryFailedImages = () => {
  qmSyncImageSecret(qmAdminSecret());
  for (const [url, entry] of qmImageCache) {
    if (entry.status === "failed") qmImageCache.delete(url);
  }
};

function qmLoadImage(url) {
  const entry = { status: "loading", objectUrl: null, ready: null };
  qmImageCache.set(url, entry);
  entry.ready = fetch(url, { headers: qmAuthHeaders("GET"), credentials: "same-origin", cache: "no-store" })
    .then(async (response) => {
      if (!response.ok) return response.status === 404 ? "missing" : "failed";
      const blob = await response.blob();
      // Forgotten while loading: discard without creating an object URL.
      if (qmImageCache.get(url) !== entry) return "stale";
      entry.objectUrl = URL.createObjectURL(blob);
      return "ok";
    })
    .catch(() => "failed")
    .then((status) => {
      entry.status = status;
    });
  return entry;
}

// A failed load fires the img's "error" event, which every caller already uses
// for its fallback; event.qmRetryable marks a failure that isn't a real "no image".
QM.setImageSrc = (img, url) => {
  qmSyncImageSecret(qmAdminSecret());
  if (!url.startsWith("/api/quartermaster/")) {
    qmImageTargets.delete(img);
    img.src = url;
    return;
  }
  const entry = qmImageCache.get(url) || qmLoadImage(url);
  if (qmImageTargets.get(img) === entry) return;
  qmImageTargets.set(img, entry);
  entry.ready.then(() => {
    if (qmImageTargets.get(img) !== entry || qmImageCache.get(url) !== entry) return;
    if (entry.status === "ok") {
      img.src = entry.objectUrl;
      return;
    }
    const event = new Event("error");
    event.qmRetryable = entry.status === "failed";
    img.dispatchEvent(event);
  });
};

QM.exportInventory = (chatId, ownerId) =>
  qmRequest(`/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(ownerId)}/export`, { method: "GET" });

QM.importInventory = (chatId, ownerId, payload) =>
  qmRequest(`/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(ownerId)}/import`, {
    method: "POST",
    body: JSON.stringify(payload),
  });

// ===== 03-image.js =====
// Quartermaster — client-side image resize/compression before upload, so a
// phone photo doesn't get shipped to (and stored on) the server at full
// resolution. Runs entirely in the browser via a canvas; the server only
// validates size/type on receipt, it never resizes anything itself.
const QM_PORTRAIT_MAX_DIMENSION = 640;
const QM_PORTRAIT_JPEG_QUALITY = 0.85;

QM.compressImageFile = function compressImageFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read the selected file."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Could not load the selected file as an image."));
      img.onload = () => {
        const scale = Math.min(1, QM_PORTRAIT_MAX_DIMENSION / Math.max(img.naturalWidth, img.naturalHeight));
        const width = Math.max(1, Math.round(img.naturalWidth * scale));
        const height = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        canvas.getContext("2d").drawImage(img, 0, 0, width, height);
        // PNG only when the source already was (preserves transparency);
        // everything else — jpeg, webp, or anything else the browser can
        // decode through the <input accept> filter — re-encodes as JPEG,
        // smaller and universally supported by the canvas encoder.
        const outputType = file.type === "image/png" ? "image/png" : "image/jpeg";
        resolve(canvas.toDataURL(outputType, outputType === "image/jpeg" ? QM_PORTRAIT_JPEG_QUALITY : undefined));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
};

// ===== 04-icons.js =====
// Quartermaster — simple inline SVG pictograms, one per equip slot, shown in
// an equipped-slot box when the slot has no equipped item, or when it does
// but that item has no matching image (see _buildOverlaySlotBox's own
// fallback logic). Deliberately plain geometric silhouettes rather than
// detailed art — they render at ~32px, and fill="currentColor" so they
// inherit whatever color the box's own text is using rather than carrying
// their own.
const QM_EXTRA_WEARABLE_ICON_PATH =
  '<circle cx="12" cy="14.5" r="5.3" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M12 3.5 14.6 6.8 12 9.4 9.4 6.8Z"/>';
const QM_SLOT_ICON_PATHS = {
  head: '<path d="M12 3a7 7 0 0 0-7 7v3.5A1.5 1.5 0 0 0 6.5 15H8v2h8v-2h1.5a1.5 1.5 0 0 0 1.5-1.5V10a7 7 0 0 0-7-7Z"/><rect x="9" y="10.5" width="6" height="1.4" rx="0.7"/>',
  neck: '<path d="M6 4 L12 12 L18 4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="15" r="2.6"/>',
  eyes: '<path d="M2 12s4-6.5 10-6.5S22 12 22 12s-4 6.5-10 6.5S2 12 2 12Z" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="12" cy="12" r="2.8"/>',
  ears: '<path d="M9.5 3.5c3.6 0 5.8 2.7 5.8 5.8 0 1.8-.9 2.8-.9 4.5 0 1.4-1.1 2.7-2.7 2.7-1.1 0-1.9-.7-1.9-1.8 0-.9.7-1.4.7-2.5 0-1.2-1-1.9-1-3.2 0-2.3.8-4 0-5.5Z"/>',
  hands:
    '<path d="M7.2 9.2a4.8 4.8 0 0 1 9.6 0v5.6a4.8 4.8 0 0 1-9.6 0Z"/><path d="M6 10.5a2 2 0 0 1 2.8-1.8L8 12.5H6Z"/>',
  back: '<rect x="6" y="7" width="12" height="14" rx="3"/><path d="M9 7V5.2a3 3 0 0 1 6 0V7" fill="none" stroke="currentColor" stroke-width="1.4"/><rect x="9" y="13" width="6" height="4" rx="1" fill-opacity="0.35"/>',
  armor_torso: '<path d="M12 2.5 6.5 5.5v5c0 6 2.7 10 5.5 10s5.5-4 5.5-10v-5Z"/>',
  outerwear_torso:
    '<path d="M8.4 3.5 3.5 6.6 5.2 11l2.1-.8v10.3h4.1V10.3L9.6 4.2Z"/><path d="M15.6 3.5l4.9 3.1-1.7 4.4-2.1-.8v10.3h-4.1V10.3l1.8-6.1Z"/>',
  midlayer_torso: '<path d="M8.4 3.6 5.6 5.2v15.3h5.5L12 10l.9 10.5h5.5V5.2l-2.8-1.6L12 10Z"/>',
  clothing_torso: '<path d="M8.3 3.8 4 6.8l2 3.2 2-1V20h8V9l2 1 2-3.2-4.3-3-1.7 1.6h-3Z"/>',
  outerwear_legs: '<path d="M8.2 3h7.6l3.7 17.5H4.5Z"/>',
  midlayer_legs: '<path d="M5.8 4h12.4l1.1 9.6h-5.4L12 9.3l-1.9 4.3H4.7Z"/>',
  armor_legs:
    '<rect x="6.5" y="4" width="4.2" height="16" rx="1.8"/><rect x="13.3" y="4" width="4.2" height="16" rx="1.8"/>',
  clothing_legs: '<path d="M7 3h10l1 8.5-1.3 9.5h-2.9l-1.3-10-1.3 10H8.3L7 11.5Z"/>',
  underwear_top:
    '<path d="M4 8c0-2.3 1.9-4.3 4-4.3S11.3 5.7 11.3 8c0 2.2-2 5.2-3.3 5.2S4 10.2 4 8Z"/><path d="M20 8c0-2.3-1.9-4.3-4-4.3S12.7 5.7 12.7 8c0 2.2 2 5.2 3.3 5.2S20 10.2 20 8Z"/>',
  underwear_bottom: '<path d="M5 5h14l-1.1 6.2c-.9 4.7-2.9 7.3-5.9 7.3s-5-2.6-5.9-7.3Z"/>',
  weapon_left_hand:
    '<path d="M11.3 2 12.7 2 12.7 14 11.3 14Z"/><rect x="8.3" y="14" width="7.4" height="1.8" rx="0.9"/><rect x="11.1" y="15.8" width="1.8" height="5.7" rx="0.9"/>',
  weapon_right_hand:
    '<path d="M11.3 2 12.7 2 12.7 14 11.3 14Z"/><rect x="8.3" y="14" width="7.4" height="1.8" rx="0.9"/><rect x="11.1" y="15.8" width="1.8" height="5.7" rx="0.9"/>',
  belt: '<rect x="2" y="10" width="20" height="4" rx="1.2"/><rect x="9.3" y="8.3" width="5.4" height="7.4" rx="1" fill-opacity="0.35"/>',
  feet: '<path d="M9 3h4v9.3l4.4 3.1c1.4 1 .7 3.1-1 3.1H7.4C6.6 18.5 6 17.8 6 17V8.5C6 5.5 7.2 3 9 3Z"/>',
  socks:
    '<path d="M8.5 6.5h5v6.6l3.6 2.5c1.3.9.7 2.9-.9 2.9H9.8c-.7 0-1.3-.6-1.3-1.3Z"/><rect x="8.5" y="3" width="5" height="2.6" rx="0.6" fill-opacity="0.45"/>',
  extra_wearable_1: QM_EXTRA_WEARABLE_ICON_PATH,
  extra_wearable_2: QM_EXTRA_WEARABLE_ICON_PATH,
  extra_wearable_3: QM_EXTRA_WEARABLE_ICON_PATH,
};

// <svg fill="currentColor"> wrapper around a slot's path markup — sizePx is
// both width and height (icons are always square). Falls back to a plain
// empty <svg> for an unrecognized slot rather than throwing, since a future
// slot addition shouldn't be able to break rendering.
QM.buildSlotIcon = function buildSlotIcon(slot, sizePx) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(sizePx));
  svg.setAttribute("height", String(sizePx));
  svg.setAttribute("fill", "currentColor");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = QM_SLOT_ICON_PATHS[slot] ?? "";
  return svg;
};

// The bundled photographic slot icon (server.mjs's SLOT_ICON_FILES) as an
// <img>, falling back to the plain SVG pictogram above on a 404 or load
// failure — same "always render something" guarantee buildSlotIcon itself
// gives for an unrecognized slot. object-fit: contain, not cover: several of
// these (the sword, the necklace) are tall/thin or wide/short rather than
// square, and cover would crop off the point or the pendant to fill a square
// box; contain letterboxes instead, which reads fine against the box's own
// dark background.
QM.buildSlotIconRaster = function buildSlotIconRaster(slot, sizePx) {
  const img = document.createElement("img");
  img.alt = "";
  img.setAttribute("aria-hidden", "true");
  Object.assign(img.style, { width: `${sizePx}px`, height: `${sizePx}px`, objectFit: "contain", display: "block" });
  img.addEventListener("error", () => {
    img.replaceWith(QM.buildSlotIcon(slot, sizePx));
  });
  QM.setImageSrc(img, QM.slotIconUrl(slot));
  return img;
};

// ===== 05-state.js =====
// Quartermaster — shared reactive state for the persona's inventory. Both
// QM.dock (the self-managed floating panel) and QM.panel (the inline
// tracker-panel accordion) read from and mutate through this single source,
// so equipping/unequipping in one place is immediately reflected in the
// other if both happen to be visible at once — each view just subscribes
// and repaints on change rather than keeping its own copy.

const QM_OWNER_ID = "persona";

// Mirrors server.mjs's EQUIP_SLOTS exactly (same order too) — client and
// server are separate bundles, so this is duplicated rather than shared.
const QM_EQUIP_SLOTS = [
  "head",
  "neck",
  "eyes",
  "ears",
  "armor_torso",
  "armor_legs",
  "outerwear_torso",
  "outerwear_legs",
  "midlayer_torso",
  "midlayer_legs",
  "clothing_torso",
  "clothing_legs",
  "underwear_top",
  "underwear_bottom",
  "back",
  "hands",
  "weapon_left_hand",
  "weapon_right_hand",
  "feet",
  "socks",
  "belt",
  "extra_wearable_1",
  "extra_wearable_2",
  "extra_wearable_3",
];
// Mirrors server.mjs's DEFAULT_ITEM_IMAGE_PROMPT_TEMPLATE/
// DEFAULT_OUTFIT_PORTRAIT_PROMPT_TEMPLATE exactly -- client and server are
// separate bundles, so this is duplicated rather than shared. Used only as
// placeholder text (what an empty saved template actually falls back to),
// never sent anywhere -- the server is the source of truth at generate time.
const QM_DEFAULT_ITEM_IMAGE_PROMPT_TEMPLATE =
  "A crisp, studio photograph of a detailed {item}, {item_description}, set on a dark slate surface, dramatic cinematic side-lighting, 8k resolution, dark neutral background, perfectly centered item sheet asset.";
const QM_DEFAULT_OUTFIT_PORTRAIT_PROMPT_TEMPLATE =
  "A full body portrait in a casual pose of {name}, {persona_appearance}, wearing {equipped_items}.";

// Three of the extension's original SLOT_GROUPS toggles (armor/underwear/
// weapon) — every other slot has no group and is always on ("just regular
// slots", per the request). Mirrors server.mjs's SLOT_GROUPS.
const QM_SLOT_GROUPS = {
  underwear: new Set(["underwear_top", "underwear_bottom"]),
  armor: new Set(["armor_torso", "armor_legs"]),
  weapons: new Set(["weapon_left_hand", "weapon_right_hand"]),
};
const QM_SLOT_LABELS = {
  head: "Head",
  neck: "Neck",
  eyes: "Eyes",
  ears: "Ears",
  armor_torso: "Armor (torso)",
  armor_legs: "Armor (legs)",
  outerwear_torso: "Outer clothing (torso)",
  outerwear_legs: "Outer clothing (legs)",
  midlayer_torso: "Mid clothing (torso)",
  midlayer_legs: "Mid clothing (legs)",
  clothing_torso: "Inner clothing (torso)",
  clothing_legs: "Inner clothing (legs)",
  underwear_top: "Underwear (top)",
  underwear_bottom: "Underwear (bottom)",
  back: "Back",
  hands: "Hands",
  weapon_left_hand: "Weapon (left hand)",
  weapon_right_hand: "Weapon (right hand)",
  feet: "Feet",
  socks: "Socks",
  belt: "Belt",
  extra_wearable_1: "Extra wearable 1",
  extra_wearable_2: "Extra wearable 2",
  extra_wearable_3: "Extra wearable 3",
};

// A raw location string ("bag", "equipped:head", "stored:closet") into
// something readable -- used by both the Recent Changes list (10-dock.js)
// and the tracker-change toast phrasing below.
function qmLocationLabel(location) {
  if (location === "bag") return "Bag";
  if (location.startsWith("equipped:")) return QM_SLOT_LABELS[location.slice("equipped:".length)] || location;
  if (location.startsWith("stored:")) return location.slice("stored:".length);
  return location;
}
// The dock's equipment overlay. Head/Eyes/Ears/Neck sit in a row above the
// portrait, Belt/Socks/Feet below it and the three extras in a row under
// that; the remaining 5 pairs sit in columns beside
// it, stretched to the portrait's own real rendered height and spread
// evenly across it (10-dock.js's middleRow/space-between) — there's no way
// to pin a slot to a real anatomical pixel position without image
// analysis, since personas vary in aspect ratio/pose, so this spreads them
// evenly instead. Order and pairing match a reference RPG equipment-screen
// layout the user provided. Every pair shares a single group (or neither
// slot has one) — never split across two different groups — so
// group-visibility only needs one check per row; QM.state.slotVisible on
// either slot in a pair always agrees with the other.
const QM_OVERLAY_TOP_SLOTS = ["head", "eyes", "ears", "neck"];
const QM_OVERLAY_BOTTOM_SLOTS = ["belt", "socks", "feet"];
const QM_OVERLAY_EXTRA_SLOTS = ["extra_wearable_1", "extra_wearable_2", "extra_wearable_3"];
const QM_OVERLAY_SLOT_PAIRS = [
  ["hands", "back"],
  ["armor_torso", "armor_legs"],
  ["clothing_torso", "clothing_legs"],
  ["underwear_top", "underwear_bottom"],
  ["weapon_left_hand", "weapon_right_hand"],
];
// The clothing layers worn over an inner clothing slot, in order outward
// from it. On the ring the three share one stack of cards (10-dock.js's
// _buildClothingLayerStack): one in front, the others as spines, always in
// this inside-out order away from the portrait.
const QM_OVERLAY_SLOT_LAYERS = {
  clothing_torso: ["midlayer_torso", "outerwear_torso"],
  clothing_legs: ["midlayer_legs", "outerwear_legs"],
};
// Fuller than QM_SLOT_LABELS would need to be for a grouped layout with a
// heading nearby (the old ring's short labels) — this overlay has no
// heading to disambiguate armor vs. clothing between rows, so every label
// carries its own context, matching the reference layout's own labels.
// Plain string — used for the unequip button's aria-label/title, not the
// visible box label (see QM_OVERLAY_SLOT_LABEL_LINES for that).
const QM_OVERLAY_SLOT_LABELS = {
  head: "Head",
  neck: "Neck",
  eyes: "Eyes",
  ears: "Ears",
  armor_torso: "Torso armor",
  armor_legs: "Legs armor",
  outerwear_torso: "Outer torso clothing",
  outerwear_legs: "Outer legs clothing",
  midlayer_torso: "Mid torso clothing",
  midlayer_legs: "Mid legs clothing",
  clothing_torso: "Inner torso clothing",
  clothing_legs: "Inner legs clothing",
  underwear_top: "Top underwear",
  underwear_bottom: "Bottom underwear",
  back: "Back accessory",
  hands: "Hands accessory",
  weapon_left_hand: "Left hand weapon",
  weapon_right_hand: "Right hand weapon",
  feet: "Feet",
  socks: "Socks",
  belt: "Belt",
  extra_wearable_1: "Extra wearable 1",
  extra_wearable_2: "Extra wearable 2",
  extra_wearable_3: "Extra wearable 3",
};
// The visible box label, pre-split into explicit lines rather than left to
// natural CSS wrapping — at a fixed box width, "Torso Clothing" wrapped
// while "Legs Clothing" didn't (different first-word length), throwing the
// two paired columns visibly out of alignment with each other. Forcing
// every multi-word label to break at the same point keeps a pair's two
// boxes the same height regardless of word length.
const QM_OVERLAY_SLOT_LABEL_LINES = {
  head: ["Head"],
  neck: ["Neck"],
  eyes: ["Eyes"],
  ears: ["Ears"],
  armor_torso: ["Torso", "armor"],
  armor_legs: ["Legs", "armor"],
  outerwear_torso: ["Outer torso", "clothing"],
  outerwear_legs: ["Outer legs", "clothing"],
  midlayer_torso: ["Mid torso", "clothing"],
  midlayer_legs: ["Mid legs", "clothing"],
  clothing_torso: ["Inner torso", "clothing"],
  clothing_legs: ["Inner legs", "clothing"],
  underwear_top: ["Top", "underwear"],
  underwear_bottom: ["Bottom", "underwear"],
  back: ["Back", "accessory"],
  hands: ["Hands", "accessory"],
  weapon_left_hand: ["Left hand", "weapon"],
  weapon_right_hand: ["Right hand", "weapon"],
  feet: ["Feet"],
  socks: ["Socks"],
  belt: ["Belt"],
  extra_wearable_1: ["Extra", "wearable 1"],
  extra_wearable_2: ["Extra", "wearable 2"],
  extra_wearable_3: ["Extra", "wearable 3"],
};
// Mirrors server.mjs's APPEARANCE_FEED_MODES; `help` is the line the Settings
// popover shows for each.
const QM_APPEARANCE_FEED_OPTIONS = [
  { value: "off", label: "Off", help: "Nothing is written." },
  { value: "outfitName", label: "Outfit name", help: "The saved outfit you're wearing, by name." },
  { value: "outfitDescription", label: "Outfit description", help: "That outfit's description." },
  {
    value: "outfitNameDescription",
    label: "Outfit name + description",
    help: "Both, e.g. “Casual, A relaxed weekend look.”",
  },
  { value: "equippedNames", label: "Equipped item names", help: "Every worn item by name." },
  {
    value: "equippedDescriptions",
    label: "Equipped item descriptions",
    help: "Every worn item's description (its name if it has none).",
  },
  {
    value: "equippedNamesDescriptions",
    label: "Equipped item names + descriptions",
    help: "Both, e.g. “Red hat, A weathered red hat. Black boots, …”",
  },
];
// Mirrors server.mjs's HIDDEN_ITEM_ACCESS_MODES.
const QM_HIDDEN_ITEM_ACCESS_OPTIONS = [
  {
    value: "userHidden",
    label: "Only you can change it — stays hidden",
    help: "The agent's changes are skipped. It can still take a worn hidden item off.",
  },
  {
    value: "userShown",
    label: "Only you can change it — becomes shown",
    help: "The agent's description, quantity and removal changes are skipped, but it can equip or move the item, which then shows it.",
  },
  {
    value: "agentHidden",
    label: "Agent can change it — stays hidden",
    help: "The agent's changes apply. It stays hidden, showing only while worn.",
  },
  {
    value: "agentShown",
    label: "Agent can change it — becomes shown",
    help: "The agent's changes apply and the item becomes shown.",
  },
];
// Once an item's image may have changed, forget what this session remembers
// about it (QM.setImageSrc's cache and _missingItemImageIds), after the request
// succeeds and before _mutate repaints, so the next paint loads it fresh.
function qmForgetItemImageAfter(request, chatId, itemId) {
  return request.then((result) => {
    QM._missingItemImageIds.delete(itemId);
    QM.forgetImage(QM.itemImageUrl(chatId, QM_OWNER_ID, itemId));
    return result;
  });
}

// Whether the pending-change "Show item" box starts ticked for this mode.
function qmAccessModeShows(mode) {
  return mode === "userShown" || mode === "agentShown";
}
const QM_COLOR_DANGER = "#dc2626";
const QM_COLOR_DANGER_FG = "#fff";
const QM_COLOR_SUCCESS = "#16a34a";
const QM_COLOR_SUCCESS_FG = "#fff";
const QM_COLOR_WARNING = "#ca8a04";

function qmSortByName(list) {
  return list.slice().sort((a, b) => a.name.localeCompare(b.name));
}

// "Item Acquired!"-style toast notifications for a completed tracker-agent
// turn. Deliberately independent of QM.dock/QM.panel and appended straight to
// document.body: the primary case is normal roleplay with the floating dock
// closed, so this can't depend on the dock ever having been opened, and it
// has to keep working when only the Tracker Panel is mounted. There is no
// capability API bridge to the Engine's own native (sonner) toast system --
// checked docs/development/optional-agent-packages.md on Marinara-Engine's
// staging branch through capability API 1.18, and the only client mount
// points a Roleplay agent package gets are roleplay-tracker (the toolbar
// launcher button) and tracker-panel, neither with a notify/toast operation
// -- so this is a small self-contained overlay, not a shortcut around a real
// one. See _reload()'s own comment for why the detection that triggers this
// lives there instead of in either view's paint method.
const QM_TOAST_STYLE_ID = "qm-toast-style";
const QM_TOAST_MAX_INDIVIDUAL = 5;
const QM_TOAST_DURATION_MS = 4000;

function qmEnsureToastStyleInjected() {
  if (typeof document === "undefined" || document.getElementById(QM_TOAST_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = QM_TOAST_STYLE_ID;
  style.textContent = `
.qm-toast-stack{position:fixed;right:12px;bottom:12px;z-index:2147483000;display:flex;flex-direction:column-reverse;gap:6px;pointer-events:none;max-width:320px;}
.qm-toast{pointer-events:auto;padding:8px 12px;border-radius:6px;border-left:3px solid currentColor;background:var(--popover,var(--card,#1a1a1a));color:var(--popover-foreground,var(--foreground,#f5f5f5));box-shadow:0 4px 16px rgba(0,0,0,0.35);font-size:12px;line-height:1.4;opacity:0;transform:translateY(8px);transition:opacity 200ms ease,transform 200ms ease;}
.qm-toast.qm-toast-visible{opacity:1;transform:translateY(0);}
.qm-toast.qm-toast-leaving{opacity:0;transform:translateY(8px);}
`;
  (document.head || document.body).appendChild(style);
}

let qmToastStack = null;
function qmEnsureToastStack() {
  if (qmToastStack && document.body.contains(qmToastStack)) return qmToastStack;
  qmEnsureToastStyleInjected();
  qmToastStack = document.createElement("div");
  qmToastStack.className = "qm-toast-stack";
  document.body.appendChild(qmToastStack);
  return qmToastStack;
}

const qmPendingToasts = [];
function qmShowToast(text, color, { avatarWarning = false } = {}) {
  if (typeof document === "undefined") return;
  const stack = qmEnsureToastStack();
  const toast = document.createElement("div");
  toast.className = "qm-toast";
  toast.style.color = color || "inherit";
  toast.textContent = text;
  stack.appendChild(toast);

  // A hidden tab can suspend the frame for many turns. Keep one turn's worth
  // (including its summary), evicting routine changes before avatar warnings.
  qmPendingToasts.push({ toast, avatarWarning });
  if (qmPendingToasts.length > QM_TOAST_MAX_INDIVIDUAL + 1) {
    const oldestChange = qmPendingToasts.findIndex((entry) => !entry.avatarWarning);
    const [expired] = qmPendingToasts.splice(Math.max(0, oldestChange), 1);
    expired.toast.remove();
  }
  if (qmPendingToasts.length > 1) return;
  requestAnimationFrame(() => {
    for (const { toast } of qmPendingToasts.splice(0)) {
      toast.classList.add("qm-toast-visible");
      setTimeout(() => {
        toast.classList.remove("qm-toast-visible");
        toast.classList.add("qm-toast-leaving");
        setTimeout(() => toast.remove(), 220);
      }, QM_TOAST_DURATION_MS);
    }
  });
}

// Narrated, plain-sentence phrasing for a toast -- deliberately separate from
// _buildRecentChangesList's "+ Added  Blue Hat" row style (10-dock.js), which
// stays untouched (already shipped and tested). Reuses qmLocationLabel
// (above) for slot/stash names.
function qmDescribeTrackerChangeForToast(change) {
  const lines = [];
  for (const entry of change.addedItems) {
    lines.push({ text: `${entry.name} added to inventory`, color: QM_COLOR_SUCCESS });
  }
  for (const entry of change.updatedItems) {
    const { before, after } = entry;
    let text;
    if (after.location.startsWith("equipped:") && before.location !== after.location) {
      text = `${entry.name} equipped to ${qmLocationLabel(after.location)}`;
    } else if (before.location.startsWith("equipped:") && after.location === "bag") {
      text = `${entry.name} unequipped`;
    } else if (after.location.startsWith("stored:") && before.location !== after.location) {
      text = `${entry.name} stored at ${qmLocationLabel(after.location)}`;
    } else if (after.location === "bag" && before.location !== after.location) {
      text = `${entry.name} moved to Bag`;
    } else if (before.quantity !== after.quantity) {
      text = `${entry.name} quantity: ${before.quantity}→${after.quantity}`;
    } else {
      text = `${entry.name} updated`;
    }
    lines.push({ text, color: QM_COLOR_WARNING });
  }
  for (const entry of change.removedItems) {
    lines.push({ text: `${entry.name} removed from inventory`, color: QM_COLOR_DANGER });
  }
  if (change.equippedOutfitName) {
    lines.push({ text: `Outfit "${change.equippedOutfitName}" equipped`, color: "inherit" });
  }
  // What the agent's change did to a hidden item (server.mjs's
  // applyAgentItemChange). "pending" gets the review popup instead.
  const hiddenText = {
    skipped: (name) => `${name} is hidden — agent change skipped`,
    shown: (name) => `${name} is now shown — its details were kept`,
    applied: (name) => `${name} updated — still hidden`,
    appliedShown: (name) => `${name} updated and now shown`,
  };
  for (const entry of change.hiddenOutcomes ?? []) {
    const describe = hiddenText[entry.outcome];
    if (describe) lines.push({ text: describe(entry.name), color: "inherit" });
  }
  return lines;
}

// Capped so a single big turn (the tracker agent can touch up to ~20 items)
// can't flood the corner of the screen with individual toasts.
function qmEnqueueChangeToasts(change) {
  const lines = qmDescribeTrackerChangeForToast(change);
  const shown = lines.slice(0, QM_TOAST_MAX_INDIVIDUAL);
  const extra = lines.length - shown.length;
  for (const { text, color } of shown) qmShowToast(text, color);
  if (extra > 0) qmShowToast(`+${extra} more changes`, "inherit");
}

// True while the user is mid-interaction with a live input/select inside
// either view — an open <select> keeps its native dropdown's owning element
// focused for as long as the popup stays open, so checking focus alone
// covers both "typing in a field" and "a dropdown is open" without needing
// a separate open/closed tracker.
function qmIsLiveEditableElement(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA";
}

// The Engine's pickers and dialogs (a host Select's window or phone sheet, a
// confirm) open on the page body, outside both views. A press, key or focus
// inside one belongs to it, not to whatever is behind it.
function qmInEngineLayer(node) {
  return Boolean(node?.closest?.('[data-chat-floating-panel], [data-component="Modal"]'));
}

function qmFocusIsInsideLiveView() {
  if (typeof document === "undefined") return false;
  const active = document.activeElement;
  // A host Select's window opened from the dock holds the focus outside it,
  // like a native <select>'s open popup.
  if (QM.dock?.isOpenFlag && qmInEngineLayer(active)) return true;
  if (!qmIsLiveEditableElement(active)) return false;
  const dockRoot = QM.dock && QM.dock.root;
  const panelRoot = QM.panel && QM.panel.container;
  return Boolean((dockRoot && dockRoot.contains(active)) || (panelRoot && panelRoot.contains(active)));
}

// The Engine dispatches this DOM event to every mounted package host when a
// chat turn's generation finishes, including the persona-inventory-updating
// post_processing tracker agent's own turn (same event packages/beholder
// already relies on for its own equivalent tracker-agent-catch-up need).
// Catching it means the dock/tracker panel catch up within moments of a
// turn landing instead of on a fixed timer, and cost zero network traffic
// while nothing has actually happened. The agent itself still runs
// asynchronously after the event fires, so a short catch-up schedule (not a
// single immediate reload) is still needed — self-cancels the moment state
// actually changes.
const QM_CATCH_UP_DELAYS = [0, 2000, 5000, 9000];
let qmCatchUpTimers = [];
let qmGenerationListenerBound = false;

function qmStateSnapshotForChangeDetection() {
  return JSON.stringify({
    items: QM.state.items,
    outfits: QM.state.outfits,
    appearanceFeedMode: QM.state.appearanceFeedMode,
    showUnderwear: QM.state.showUnderwear,
    showArmor: QM.state.showArmor,
    showWeapons: QM.state.showWeapons,
    personaAvatarUrl: QM.state.personaAvatarUrl,
    playerIsCharacter: QM.state.playerIsCharacter,
    replaceRealAvatarOnEquip: QM.state.replaceRealAvatarOnEquip,
    previousSnapshot: QM.state.previousSnapshot,
    lastTrackerChange: QM.state.lastTrackerChange,
    pendingHiddenChanges: QM.state.pendingHiddenChanges,
  });
}

function qmScheduleCatchUpReload() {
  for (const timer of qmCatchUpTimers) clearTimeout(timer);
  qmCatchUpTimers = [];
  const before = qmStateSnapshotForChangeDetection();
  for (const delay of QM_CATCH_UP_DELAYS) {
    qmCatchUpTimers.push(
      setTimeout(async () => {
        // No viewer left to show it, or the user's mid-edit — the next
        // generation event (or the focusout catch-up below) will retry.
        if (!QM.state._activeViewers || qmFocusIsInsideLiveView()) return;
        await QM.state._reload();
        if (qmStateSnapshotForChangeDetection() !== before) {
          for (const timer of qmCatchUpTimers) clearTimeout(timer);
          qmCatchUpTimers = [];
        }
      }, delay),
    );
  }
}

function qmBindGenerationListener() {
  if (qmGenerationListenerBound || typeof window === "undefined") return;
  qmGenerationListenerBound = true;
  window.addEventListener("marinara:generation-complete", (event) => {
    const chatId = event?.detail?.chatId;
    if (chatId && chatId === QM.state.chatId && QM.state._activeViewers > 0) qmScheduleCatchUpReload();
  });
}

// Registered once, module-wide (not per mount/unmount), since it's a no-op
// whenever no viewer is registered. Catches the user up as soon as they
// finish editing instead of leaving them looking at stale data until the
// next generation event — "focusout" (unlike "blur") bubbles, so one
// delegated listener covers every field/select either view ever builds. The
// delay lets focus land on wherever it's actually going next (tabbing to
// another field, a <select>'s popup closing) before deciding the user is
// done.
if (typeof document !== "undefined") {
  document.addEventListener(
    "focusout",
    () => {
      if (!QM.state._activeViewers) return;
      setTimeout(() => {
        if (QM.state.chatId && !qmFocusIsInsideLiveView()) QM.state._reload();
      }, 200);
    },
    true,
  );
}

QM.state = {
  chatId: null,
  items: null,
  outfits: null,
  appearanceFeedMode: "off",
  // Per-group defaults (matches server.mjs's SLOT_GROUP_DEFAULTS): underwear
  // off so a fresh inventory is SFW; armor/weapons on since most characters
  // use them. Off hides that group's slots from the dock's portrait ring,
  // the tracker panel's Equipped list, and the default-slot picker, and the
  // server independently rejects equipping into them — see server.mjs's
  // normalizeLocation.
  showUnderwear: false,
  showArmor: true,
  showWeapons: true,
  personaAvatarUrl: null,
  // The chat plays a Characters card, whose avatar Quartermaster can't replace.
  playerIsCharacter: false,
  replaceRealAvatarOnEquip: false,
  // Set (server-side, via reconcileTrackerOutput) right before each
  // tracker-agent turn applies its changes — non-null means "Restore
  // Inventory" in Settings has something to revert to. See
  // server.mjs's own comment for the single-level (not full history) scope.
  previousSnapshot: null,
  // What the last tracker-agent turn actually did, in review-able form —
  // the Recent Changes view in Settings. Always in lockstep with
  // previousSnapshot (see server.mjs's reconcileTrackerOutput).
  lastTrackerChange: null,
  // Generate Image settings — a purely local, per-chat preference read only
  // when Quartermaster itself generates an image; see server.mjs's own
  // field comments for why this never affects any other feature. Empty
  // template string means "use the built-in default", not the literal text.
  imageConnectionId: null,
  itemImagePromptTemplate: "",
  outfitPortraitPromptTemplate: "",
  // Hidden items (per chat; see server.mjs's loadInventoryState for each).
  askBeforeHiddenChanges: true,
  hiddenItemAccess: "userHidden",
  wardrobeUsesHidden: false,
  hiddenOnlyInHiddenTab: true,
  // Agent changes to hidden items waiting for the user (QM.pending shows them).
  pendingHiddenChanges: [],
  error: null,
  _chatToken: 0,
  _reloadToken: 0,
  _listeners: new Set(),

  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  },

  _notify() {
    for (const fn of this._listeners) fn();
  },

  setChat(chatId) {
    if (this.chatId === chatId) return;
    this._chatToken++;
    this._reloadToken++;
    this.chatId = chatId;
    this.items = null;
    this.outfits = null;
    this.appearanceFeedMode = "off";
    this.showUnderwear = false;
    this.showArmor = true;
    this.showWeapons = true;
    this.personaAvatarUrl = null;
    this.playerIsCharacter = false;
    this.replaceRealAvatarOnEquip = false;
    this.previousSnapshot = null;
    this.lastTrackerChange = null;
    this.imageConnectionId = null;
    this.itemImagePromptTemplate = "";
    this.outfitPortraitPromptTemplate = "";
    this.askBeforeHiddenChanges = true;
    this.hiddenItemAccess = "userHidden";
    this.wardrobeUsesHidden = false;
    this.hiddenOnlyInHiddenTab = true;
    this.pendingHiddenChanges = [];
    this.error = null;
    // A selected equip-slot picker (QM.dock's own UI state, not this
    // object's) doesn't carry any meaning across a chat switch — the slot
    // NAMES are the same fixed set everywhere, so leaving one "selected"
    // wouldn't crash, but it would look like a stale leftover from the
    // previous chat.
    if (QM.dock) QM.dock.selectedSlot = null;
    // A run of Generate missing images belongs to the chat it was started in.
    QM.dock?._dropMissingImages?.();
    // So do the Kits windows (17-kits.js).
    QM.dock?._closeKits?.();
    if (QM.dock) {
      QM.dock._kitOfferChecked = null;
      QM.dock._kitOfferFailed = null;
      QM.dock._kitOfferToken = (QM.dock._kitOfferToken ?? 0) + 1;
    }
    this._notify();
    this.ensureLoaded();
  },

  ensureLoaded() {
    if (!this.chatId || this.items !== null) return;
    this._reload();
  },

  // Neither view has any way to know the server-side tracker agent changed
  // something purely from its own state — that happens inside the
  // post_processing pipeline. Catching the Engine's own
  // "marinara:generation-complete" event (qmBindGenerationListener, above)
  // is the fix, ref-counted so the dock and tracker panel can both be open
  // without either one unregistering the other's ability to react to it
  // when it closes first.
  _activeViewers: 0,

  startPolling() {
    this._activeViewers += 1;
    qmBindGenerationListener();
  },

  stopPolling() {
    this._activeViewers = Math.max(0, this._activeViewers - 1);
    if (this._activeViewers === 0) {
      for (const timer of qmCatchUpTimers) clearTimeout(timer);
      qmCatchUpTimers = [];
    }
  },

  async _reload() {
    const chatId = this.chatId;
    if (!chatId) return;
    const token = ++this._reloadToken;
    try {
      const result = await QM.listItems(chatId, QM_OWNER_ID);
      if (this.chatId !== chatId || token !== this._reloadToken) return;
      const next = {
        items: result.items,
        outfits: result.outfits,
        appearanceFeedMode: result.appearanceFeedMode,
        showUnderwear: result.showUnderwear === true,
        showArmor: result.showArmor !== false,
        showWeapons: result.showWeapons !== false,
        personaAvatarUrl: result.personaAvatarUrl || null,
        playerIsCharacter: result.playerIsCharacter === true,
        replaceRealAvatarOnEquip: result.replaceRealAvatarOnEquip === true,
        previousSnapshot: result.previousSnapshot ?? null,
        lastTrackerChange: result.lastTrackerChange ?? null,
        imageConnectionId: result.imageConnectionId ?? null,
        itemImagePromptTemplate: result.itemImagePromptTemplate || "",
        outfitPortraitPromptTemplate: result.outfitPortraitPromptTemplate || "",
        askBeforeHiddenChanges: result.askBeforeHiddenChanges !== false,
        hiddenItemAccess: result.hiddenItemAccess || "userHidden",
        wardrobeUsesHidden: result.wardrobeUsesHidden === true,
        hiddenOnlyInHiddenTab: result.hiddenOnlyInHiddenTab !== false,
        pendingHiddenChanges: result.pendingHiddenChanges ?? [],
      };
      // A repaint rebuilds every card's DOM wholesale (there's no cheap way
      // to patch just the one thing that changed) — item images in
      // particular re-fetch and visibly flicker on every rebuild. Most poll
      // ticks land with nothing actually different server-side (the poll's
      // whole job is catching a tracker-agent turn or another view's edit,
      // which is the exception, not the norm), so compare before assigning
      // and skip the notify entirely when nothing changed, rather than
      // repainting every 5 seconds regardless.
      const current = {
        items: this.items,
        outfits: this.outfits,
        appearanceFeedMode: this.appearanceFeedMode,
        showUnderwear: this.showUnderwear,
        showArmor: this.showArmor,
        showWeapons: this.showWeapons,
        personaAvatarUrl: this.personaAvatarUrl,
        playerIsCharacter: this.playerIsCharacter,
        replaceRealAvatarOnEquip: this.replaceRealAvatarOnEquip,
        previousSnapshot: this.previousSnapshot,
        lastTrackerChange: this.lastTrackerChange,
        imageConnectionId: this.imageConnectionId,
        itemImagePromptTemplate: this.itemImagePromptTemplate,
        outfitPortraitPromptTemplate: this.outfitPortraitPromptTemplate,
        askBeforeHiddenChanges: this.askBeforeHiddenChanges,
        hiddenItemAccess: this.hiddenItemAccess,
        wardrobeUsesHidden: this.wardrobeUsesHidden,
        hiddenOnlyInHiddenTab: this.hiddenOnlyInHiddenTab,
        pendingHiddenChanges: this.pendingHiddenChanges,
      };
      // "Item Acquired!" toasts: only for a genuinely NEW tracker turn, not the
      // first load of a chat that already has history (previousChange starts
      // null on setChat) and not a poll tick that reloaded the same
      // lastTrackerChange again. Lives here, not in either view's paint
      // method, since this is the one place a fresh turn is ever detected
      // regardless of which view (dock, tracker panel, both) is subscribed.
      const previousChange = current.lastTrackerChange;
      const incomingChange = next.lastTrackerChange;
      if (
        previousChange &&
        incomingChange &&
        JSON.stringify(previousChange) !== JSON.stringify(incomingChange) &&
        (incomingChange.addedItems.length > 0 ||
          incomingChange.updatedItems.length > 0 ||
          incomingChange.removedItems.length > 0 ||
          (incomingChange.hiddenOutcomes ?? []).length > 0 ||
          incomingChange.equippedOutfitName)
      ) {
        qmEnqueueChangeToasts(incomingChange);
      }

      const changed = this.error !== null || JSON.stringify(next) !== JSON.stringify(current);
      Object.assign(this, next);
      this.error = null;
      if (!changed) return;
    } catch (error) {
      if (this.chatId !== chatId || token !== this._reloadToken) return;
      this.error = error && error.message ? error.message : String(error);
    }
    this._notify();
  },

  async _mutate(request) {
    const chatId = this.chatId;
    if (!chatId) return;
    const chatToken = this._chatToken;
    let outcome;
    try {
      const result = await request;
      if (this.chatId !== chatId || chatToken !== this._chatToken) return;
      if (result.items !== undefined) this.items = result.items;
      if (result.outfits !== undefined) this.outfits = result.outfits;
      if (result.appearanceFeedMode !== undefined) this.appearanceFeedMode = result.appearanceFeedMode;
      if (result.showUnderwear !== undefined) this.showUnderwear = result.showUnderwear;
      if (result.showArmor !== undefined) this.showArmor = result.showArmor;
      if (result.showWeapons !== undefined) this.showWeapons = result.showWeapons;
      if (result.replaceRealAvatarOnEquip !== undefined)
        this.replaceRealAvatarOnEquip = result.replaceRealAvatarOnEquip;
      if (result.previousSnapshot !== undefined) this.previousSnapshot = result.previousSnapshot;
      if (result.lastTrackerChange !== undefined) this.lastTrackerChange = result.lastTrackerChange;
      if (result.imageConnectionId !== undefined) this.imageConnectionId = result.imageConnectionId;
      if (result.itemImagePromptTemplate !== undefined) this.itemImagePromptTemplate = result.itemImagePromptTemplate;
      if (result.outfitPortraitPromptTemplate !== undefined)
        this.outfitPortraitPromptTemplate = result.outfitPortraitPromptTemplate;
      for (const key of [
        "askBeforeHiddenChanges",
        "hiddenItemAccess",
        "wardrobeUsesHidden",
        "hiddenOnlyInHiddenTab",
        "pendingHiddenChanges",
      ]) {
        if (result[key] !== undefined) this[key] = result[key];
      }
      this.error = null;
      outcome = { ok: true, result };
    } catch (error) {
      const changedChat = this.chatId !== chatId || chatToken !== this._chatToken;
      const message = error && error.message ? error.message : String(error);
      // The persona update survives a chat switch or a background refresh.
      if (error?.status === 409 && error.body?.avatarUpdated === true) {
        qmShowToast(
          changedChat
            ? "An outfit edit in your previous chat changed the avatar but didn't save. Check that persona."
            : message,
          "inherit",
          { avatarWarning: true },
        );
      }
      if (changedChat) return;
      this.error = message;
      outcome = { ok: false, error: this.error };
    }
    // A read already in flight must not undo this completed edit or its error.
    this._reloadToken++;
    this._notify();
    return outcome;
  },

  addItem(item) {
    return this._mutate(QM.addItem(this.chatId, QM_OWNER_ID, item));
  },
  // A rename can change which image an item shows (a different name match),
  // and Unlink ({ imageFile: null }) always does.
  updateItem(itemId, patch) {
    const request = QM.updateItem(this.chatId, QM_OWNER_ID, itemId, patch);
    const imageMayChange = "name" in patch || "imageFile" in patch;
    return this._mutate(imageMayChange ? qmForgetItemImageAfter(request, this.chatId, itemId) : request);
  },
  deleteItem(itemId) {
    return this._mutate(QM.deleteItem(this.chatId, QM_OWNER_ID, itemId));
  },
  // source: "uploaded" or "generated".
  uploadItemImage(itemId, imageDataUrl, source = "uploaded") {
    const request = QM.uploadItemImage(this.chatId, QM_OWNER_ID, itemId, imageDataUrl, source);
    return this._mutate(qmForgetItemImageAfter(request, this.chatId, itemId));
  },
  // Another name match may show once the file is gone, so this re-checks
  // rather than marking the item as having no image.
  deleteItemImage(itemId) {
    const request = QM.deleteItemImage(this.chatId, QM_OWNER_ID, itemId);
    return this._mutate(qmForgetItemImageAfter(request, this.chatId, itemId));
  },
  // This chat's item stops using its saved file and goes back to name
  // matching; the file stays on disk for anything else using it.
  unlinkItemImage(itemId) {
    return this.updateItem(itemId, { imageFile: null });
  },
  // Read-only, like exportInventory: the dock's image details.
  itemImageInfo(itemId) {
    return QM.itemImageInfo(this.chatId, QM_OWNER_ID, itemId);
  },
  unequipAll() {
    return this._mutate(QM.unequipAll(this.chatId, QM_OWNER_ID));
  },
  restoreInventory() {
    return this._mutate(QM.restoreInventory(this.chatId, QM_OWNER_ID));
  },
  revertTrackerItem(itemId) {
    return this._mutate(QM.revertTrackerItem(this.chatId, QM_OWNER_ID, itemId));
  },
  // Read-only — doesn't touch `this` state, just hands the caller (the dock's
  // export button) the payload to write out as a file.
  exportInventory() {
    return QM.exportInventory(this.chatId, QM_OWNER_ID);
  },
  importInventory(payload) {
    return this._mutate(QM.importInventory(this.chatId, QM_OWNER_ID, payload));
  },
  createOutfit(outfit) {
    return this._mutate(QM.createOutfit(this.chatId, QM_OWNER_ID, outfit));
  },
  updateOutfit(outfitId, patch) {
    return this._mutate(QM.updateOutfit(this.chatId, QM_OWNER_ID, outfitId, patch));
  },
  equipOutfit(outfitId) {
    return this._mutate(QM.equipOutfit(this.chatId, QM_OWNER_ID, outfitId));
  },
  deleteOutfit(outfitId) {
    return this._mutate(QM.deleteOutfit(this.chatId, QM_OWNER_ID, outfitId));
  },
  // Read-only preview — bypasses _mutate like exportInventory() above, since
  // nothing gets written until confirmWardrobe below is called.
  generateWardrobe(direction, includePersonaContext) {
    return QM.generateWardrobe(this.chatId, QM_OWNER_ID, direction, includePersonaContext);
  },
  // _mutate applies the returned items/outfits but only reads the fields it
  // recognizes — it drops the response's own `summary` field. Returning the
  // same (already-settled) request lets the caller read `summary` too,
  // without a second network round trip; a caller doing so must wrap it in
  // its own try/catch, since a rejection is still a rejection on re-await.
  async confirmWardrobe(proposal, hiddenChoices) {
    const request = QM.confirmWardrobe(this.chatId, QM_OWNER_ID, proposal, hiddenChoices);
    await this._mutate(request);
    return request;
  },
  // Hiding a worn item takes it off (server.mjs's item PATCH route).
  setItemHidden(itemId, hidden) {
    return this.updateItem(itemId, { hidden });
  },
  setDescriptionLocked(itemId, locked) {
    return this.updateItem(itemId, { descriptionLocked: locked });
  },
  setOutfitHidden(outfitId, hidden) {
    return this.updateOutfit(outfitId, { hidden });
  },
  // askBeforeHiddenChanges, hiddenItemAccess, wardrobeUsesHidden, hiddenOnlyInHiddenTab.
  updateHiddenSetting(key, value) {
    return this._mutate(QM.updateSettings(this.chatId, QM_OWNER_ID, { [key]: value }));
  },
  // decision: { decision: "accept" | "keep", show, override }. Returns the
  // server's answer; a stale accept comes back as { stale: true, before,
  // current, after } (status 409) for the caller to show, without an error.
  // An answer that arrives after the user left the chat changes nothing.
  async resolvePending(pendingId, decision) {
    const chatId = this.chatId;
    const chatToken = this._chatToken;
    const response = await QM.resolvePending(chatId, QM_OWNER_ID, pendingId, decision).catch((error) => ({
      ok: false,
      status: 0,
      body: { error: error.message },
    }));
    if (this.chatId !== chatId || chatToken !== this._chatToken) return {};
    if (response.ok) {
      await this._mutate(Promise.resolve(response.body));
    } else if (response.status === 409 && response.body?.stale) {
      return { stale: true, ...response.body };
    } else if (response.body?.gone) {
      return { gone: true };
    } else {
      this.error = response.body?.error || "Couldn't settle that change";
      this._notify();
    }
    return response.body ?? {};
  },
  markPendingSeen(ids) {
    if (ids.length === 0) return Promise.resolve();
    return this._mutate(QM.markPendingSeen(this.chatId, QM_OWNER_ID, ids));
  },
  uploadOutfitPortrait(outfitId, imageDataUrl) {
    const chatId = this.chatId;
    return this._mutate(
      QM.uploadOutfitPortrait(chatId, QM_OWNER_ID, outfitId, imageDataUrl).then((result) => {
        QM.forgetImage(QM.outfitPortraitUrl(chatId, QM_OWNER_ID, outfitId));
        return result;
      }),
    );
  },
  deleteOutfitPortrait(outfitId) {
    const chatId = this.chatId;
    return this._mutate(
      QM.deleteOutfitPortrait(chatId, QM_OWNER_ID, outfitId).then((result) => {
        QM.forgetImage(QM.outfitPortraitUrl(chatId, QM_OWNER_ID, outfitId));
        return result;
      }),
    );
  },
  updateAppearanceFeedMode(mode) {
    return this._mutate(QM.updateSettings(this.chatId, QM_OWNER_ID, { appearanceFeedMode: mode }));
  },
  updateImageConnectionId(value) {
    return this._mutate(QM.updateSettings(this.chatId, QM_OWNER_ID, { imageConnectionId: value || null }));
  },
  updateItemImagePromptTemplate(value) {
    return this._mutate(QM.updateSettings(this.chatId, QM_OWNER_ID, { itemImagePromptTemplate: value }));
  },
  updateOutfitPortraitPromptTemplate(value) {
    return this._mutate(QM.updateSettings(this.chatId, QM_OWNER_ID, { outfitPortraitPromptTemplate: value }));
  },
  updateShowUnderwear(value) {
    return this._mutate(QM.updateSettings(this.chatId, QM_OWNER_ID, { showUnderwear: value }));
  },
  updateShowArmor(value) {
    return this._mutate(QM.updateSettings(this.chatId, QM_OWNER_ID, { showArmor: value }));
  },
  updateShowWeapons(value) {
    return this._mutate(QM.updateSettings(this.chatId, QM_OWNER_ID, { showWeapons: value }));
  },
  updateReplaceRealAvatarOnEquip(value) {
    return this._mutate(QM.updateSettings(this.chatId, QM_OWNER_ID, { replaceRealAvatarOnEquip: value }));
  },

  // A group with no toggle (e.g. undefined) is always visible.
  groupVisible(group) {
    if (!group) return true;
    if (group === "underwear") return this.showUnderwear;
    if (group === "armor") return this.showArmor;
    if (group === "weapons") return this.showWeapons;
    return true;
  },

  // Single choke point every consumer (portrait ring, tracker panel, the
  // default-slot picker) calls instead of checking QM_SLOT_GROUPS directly.
  slotVisible(slot) {
    for (const [group, slots] of Object.entries(QM_SLOT_GROUPS)) {
      if (slots.has(slot)) return this.groupVisible(group);
    }
    return true;
  },

  // Derived, sorted views. Every list-producing getter sorts A-Z here so
  // no render path can accidentally show raw insertion order again.
  // Favorited items sort first (then A-Z within each group) -- itemsByLocationCategory below
  // just buckets whatever order this produces, so the favorite-first sort flows through to the
  // tracker panel's per-stash grouping too without that consumer doing anything differently.
  bagItems() {
    return (this.items ?? [])
      .filter((item) => !item.location.startsWith("equipped:"))
      .slice()
      .sort((a, b) => (a.favorite !== b.favorite ? (a.favorite ? -1 : 1) : a.name.localeCompare(b.name)));
  },

  // [{ label, items }], Bag first then each "stored:<name>" category A-Z by
  // label; items within a category A-Z by name.
  itemsByLocationCategory() {
    const categories = new Map();
    for (const item of this.bagItems()) {
      const label = item.location === "bag" ? "Bag" : item.location.slice("stored:".length);
      if (!categories.has(label)) categories.set(label, []);
      categories.get(label).push(item);
    }
    const labels = [...categories.keys()].sort((a, b) => {
      if (a === "Bag") return -1;
      if (b === "Bag") return 1;
      return a.localeCompare(b);
    });
    return labels.map((label) => ({ label, items: categories.get(label) }));
  },

  // [{ slot, item }] for occupied slots, in EQUIP_SLOTS' fixed anatomical
  // order — that order is itself the sort, not insertion order. A hidden
  // group's entries drop out here too, the same as the portrait ring's slot
  // boxes — so every consumer (tracker panel, dock) agrees on what's
  // visible, not just the dock's own layout.
  equippedEntries() {
    const items = this.items ?? [];
    const entries = [];
    for (const slot of QM_EQUIP_SLOTS) {
      if (!this.slotVisible(slot)) continue;
      const item = items.find((candidate) => candidate.location === `equipped:${slot}`);
      if (item) entries.push({ slot, item });
    }
    return entries;
  },

  itemInSlot(slot) {
    return (this.items ?? []).find((item) => item.location === `equipped:${slot}`) ?? null;
  },

  sortedOutfits() {
    return qmSortByName(this.outfits ?? []);
  },

  // Each slot carries its own name/description snapshot now (not just an
  // item id — a saved outfit is a durable record, not a live reference:
  // server.mjs's applyOutfitEquip recreates a
  // missing item from this same snapshot). Reads the name straight off the
  // outfit, so this shows correctly even for an item that's since been
  // deleted or dropped by a tracker-agent turn.
  outfitItemNames(outfit) {
    return Object.values(outfit.slots ?? {})
      .map((snapshot) => (snapshot && typeof snapshot === "object" ? snapshot.name : null))
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));
  },

  // An outfit stays "the current outfit" as long as every slot IT saved is
  // still worn exactly as saved — equipping something extra in a slot the
  // outfit never claimed doesn't unequip it, only swapping out one of the
  // outfit's own slots does. Mirrors server.mjs's outfitMatchesCurrent
  // exactly (see its own comment for why this isn't exact-set equality).
  outfitMatchesCurrent(outfit) {
    const current = {};
    for (const item of this.items ?? []) {
      if (item.location.startsWith("equipped:")) current[item.location.slice("equipped:".length)] = item.id;
    }
    const outfitEntries = Object.entries(outfit.slots ?? {});
    if (outfitEntries.length === 0) return false; // a slotless outfit is never "currently worn"
    return outfitEntries.every(([slot, snapshot]) => {
      const itemId = snapshot && typeof snapshot === "object" ? snapshot.itemId : snapshot;
      return current[slot] === itemId;
    });
  },

  // The one outfit shown as equipped. Several can match at once (one saved
  // with a coat and one without, or two saved from the same items); the pick
  // is the match covering the most slots, then the one equipped or saved by
  // name most recently (`chosen`), then the first. Mirrors server.mjs's activeOutfit.
  activeOutfit() {
    let best = null;
    let bestSize = 0;
    for (const outfit of this.outfits ?? []) {
      if (!this.outfitMatchesCurrent(outfit)) continue;
      const size = Object.keys(outfit.slots ?? {}).length;
      if (
        !best ||
        size > bestSize ||
        (size === bestSize && (Number(outfit.chosen) || 0) > (Number(best.chosen) || 0))
      ) {
        best = outfit;
        bestSize = size;
      }
    }
    return best;
  },

  // The equipped outfit's portrait, if it has one — the portrait ring shows it
  // in place of the persona's own avatar.
  activeOutfitPortraitUrl() {
    const active = this.activeOutfit();
    return active?.portraitFile ? QM.outfitPortraitUrl(this.chatId, QM_OWNER_ID, active.id) : null;
  },
};

// ===== 07-ui.js =====
// Quartermaster — small shared DOM-building helpers used by both QM.dock
// (the floating panel) and QM.panel (the inline tracker-panel accordion),
// so the two views stay visually and behaviorally consistent instead of
// each hand-rolling their own button/input styling.

// Inline styles (Object.assign(el.style, ...) below) can't express :hover,
// :active, or :focus-visible at all — those need a real stylesheet rule.
// Injected once, globally, since both the dock and the tracker-panel
// accordion share QM.button(). brightness() rather than per-variant hover
// colors so it works uniformly across every bg (--primary, --secondary, the
// fixed danger/success reds/greens) without a hover color per variant.
const QM_BUTTON_STYLE_ID = "qm-button-style";
const QM_BUTTON_STYLE = `
.qm-btn{ transition: filter 0.1s ease, transform 0.05s ease; }
.qm-btn:hover{ filter: brightness(1.12); }
.qm-btn:active{ filter: brightness(0.92); transform: translateY(1px); }
.qm-btn:focus-visible{ outline: 2px solid var(--ring, var(--border, currentcolor)); outline-offset: 1px; }
`;

function qmEnsureButtonStyle() {
  if (document.getElementById(QM_BUTTON_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = QM_BUTTON_STYLE_ID;
  style.textContent = QM_BUTTON_STYLE;
  (document.head || document.body).appendChild(style);
}

QM.textNode = function textNode(text) {
  const node = document.createElement("p");
  node.style.margin = "0 0 8px";
  node.textContent = text;
  return node;
};

QM.smallInput = function smallInput(tag) {
  const el = document.createElement(tag);
  Object.assign(el.style, {
    background: "var(--input, transparent)",
    color: "inherit",
    border: "1px solid var(--border, rgba(0,0,0,0.2))",
    borderRadius: "var(--radius, 4px)",
    padding: "2px 4px",
    fontSize: "12px",
  });
  // <select>'s CLOSED box respects author background/color reliably, but the
  // OPEN dropdown popup is largely native-rendered by the browser —
  // Chromium in particular picks its colors from color-scheme, ignoring
  // var(--input)/color:inherit. Rather than hardcoding light (which put a
  // bright white popup against a dark app), read the Engine's own theme
  // signal — App.tsx sets document.documentElement.dataset.theme on every
  // theme change, mirrored to :root's own color-scheme — and match it, so
  // the popup at least looks native-dark or native-light instead of always
  // light. Still an approximation (real per-variable popup theming isn't
  // reliably achievable across browsers), but a matching native scheme reads
  // far less jarring than a fixed white box in a dark app. A select shows
  // natively only on an Engine without host controls (QM.hostControl).
  if (tag === "select") {
    const isDark = document.documentElement.dataset.theme !== "light";
    el.style.colorScheme = isDark ? "dark" : "light";
    el.style.background = isDark ? "#1a1a1a" : "#fff";
    el.style.color = isDark ? "#f2f2f2" : "#000";
  }
  return el;
};

// Shared button factory so danger/success/neutral styling stays consistent.
// bg/fg are CSS color values; border draws a themed outline for neutral
// (non-colored) buttons instead of a solid fill.
QM.button = function button(text, { bg, fg, border } = {}) {
  qmEnsureButtonStyle();
  const el = document.createElement("button");
  el.type = "button";
  el.className = "qm-btn";
  el.textContent = text;
  Object.assign(el.style, {
    background: bg ?? "var(--primary, #444)",
    color: fg ?? "var(--primary-foreground, #fff)",
    border: border ? "1px solid var(--border, rgba(0,0,0,0.2))" : "none",
    borderRadius: "var(--radius, 4px)",
    padding: "2px 8px",
    cursor: "pointer",
    fontSize: "12px",
  });
  return el;
};

// Wraps instead of a single-line <input> that cut long text off — shared by
// item cards, the equipped-slot box, and saved-outfit cards, so a
// description is always fully readable regardless of which view it's shown
// in. onChange is called with the raw string on blur/change, same trigger
// point the old single-line input used; the caller decides what to update
// (QM.state.updateItem vs. updateOutfit).
QM.descriptionTextarea = function descriptionTextarea(value, onChange) {
  const textarea = document.createElement("textarea");
  textarea.placeholder = "Description";
  textarea.value = value || "";
  textarea.rows = 2;
  Object.assign(textarea.style, {
    background: "var(--input, transparent)",
    color: "inherit",
    border: "1px solid var(--border, rgba(0,0,0,0.2))",
    borderRadius: "var(--radius, 4px)",
    padding: "4px 6px",
    fontSize: "12px",
    font: "inherit",
    resize: "vertical",
    width: "100%",
    boxSizing: "border-box",
  });
  textarea.addEventListener("change", () => onChange(textarea.value));
  return textarea;
};

QM.defaultSlotSelect = function defaultSlotSelect(item) {
  const select = QM.smallInput("select");
  const noneOption = document.createElement("option");
  noneOption.value = "";
  noneOption.textContent = "Default slot…";
  select.appendChild(noneOption);
  // A hidden group's slots drop out of the picker, matching the portrait
  // ring — same "disabled AND hidden" behavior as the original extension's
  // groupEnabled(), not just a cosmetic hide.
  for (const slot of QM_EQUIP_SLOTS) {
    if (!QM.state.slotVisible(slot)) continue;
    const option = document.createElement("option");
    option.value = slot;
    option.textContent = QM_SLOT_LABELS[slot];
    select.appendChild(option);
  }
  select.value = item.defaultSlot || "";
  select.addEventListener("change", () => QM.state.updateItem(item.id, { defaultSlot: select.value || null }));
  return select;
};

// A host control renders in this element. It unmounts the control when a
// repaint drops the element from the page (the equipped section and the
// dialogs are rebuilt or removed wholesale), and renders it again if the
// element comes back.
class QmHostControlElement extends HTMLElement {
  connectedCallback() {
    this.qmUnmount ??= this.qmRender?.() ?? null;
  }

  disconnectedCallback() {
    this.qmUnmount?.();
    this.qmUnmount = null;
  }
}
const QM_HOST_CONTROL_TAG = "qm-host-control";

// Shows the Engine's Select or Checkbox (mountHostControl) in place of a
// native <select> or checkbox. The native control stays in the page, hidden,
// and keeps the value: code goes on reading and setting its value, checked
// state, options and disabled state and hearing its change event, and the
// host control follows it. Returns the element to insert, which is the native
// control itself on an Engine without host controls (before 2.5.3). `label`
// names a select and titles its picker; `className` is a select's field look
// (QM_DOCK_STYLE in 10-dock.js).
QM.hostControl = function hostControl(native, label, className = "qm-host-select") {
  if (!customElements.get(QM_HOST_CONTROL_TAG)) customElements.define(QM_HOST_CONTROL_TAG, QmHostControlElement);
  const checkbox = native.type === "checkbox";
  const key = checkbox ? "checked" : "value";
  const holder = document.createElement(QM_HOST_CONTROL_TAG);
  // React owns everything inside its root, so the native control sits beside it.
  const island = document.createElement("span");
  island.style.display = "contents";
  const pick = (next) => {
    native[key] = next;
    native.dispatchEvent(new Event("change", { bubbles: true }));
  };
  holder.qmRender = () =>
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
  holder.qmUnmount = holder.qmRender();
  if (!holder.qmUnmount) return native;

  // A repaint setting the value, connections loading in, or a field turning
  // disabled render the host control again.
  const refresh = () => holder.qmUnmount && holder.qmRender();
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
  holder.append(island, native);
  return holder;
};

// ===== 10-dock.js =====
// Quartermaster — self-managed floating sheet panel. Mirrors Beholder's
// BH.dock (src/80-dock.js): the host's Tracker Panel is small and shared
// chrome, not roomy enough for a real character-sheet layout (portrait,
// equip-slot columns, inventory grid). So the panel lives in its own
// fixed-position element appended to document.body, independent of any
// host-provided slot container.
//
// A pure view over QM.state (05-state.js) — subscribes while open, repaints
// on every change, unsubscribes while closed. The tracker-panel slot has its
// own inline accordion view (15-panel.js) reading the same state, so
// equipping something in one place is reflected in the other immediately.
//
// Styled with the host's own CSS custom properties (--popover, --foreground,
// --border, etc. — defined on :root in the Engine's globals.css) for general
// chrome, since our panel is plain light DOM appended under document.body
// and inherits them directly. Destructive/dismiss and save/create actions
// use fixed red/green instead of var(--destructive)/var(--primary) on
// purpose — this app's own theme maps --destructive to the same purple as
// --primary, so following it would lose the actual red/green danger-vs-safe
// signal, which matters more here than perfect theme fidelity.
//
// Draggable/resizable/mobile-aware: ported from Beholder's own dock, which
// solves the identical problem (a floating panel over the same host) —
// geometry as CSS custom properties + a stylesheet with !important (inline
// styles can't express :hover or @media, so position/size move out of
// Object.assign and into QM_DOCK_STYLE below), pointerdown-driven move/
// resize, chat-area bounds clamping via the same .rpg-chat-area/TopBar
// selectors, and a 767px mobile breakpoint that goes full-screen — same
// breakpoint Beholder uses elsewhere in the host, kept consistent rather
// than picked independently. touch-action:none on drag surfaces and
// env(safe-area-inset-bottom) on the scrolling body are both host
// conventions confirmed against Pixelforge's own touch surfaces, not
// Quartermaster-specific choices.

const QM_DOCK_STYLE_ID = "qm-dock-style";
const QM_DOCK_STYLE = `
#qm-dock-root{
  position:fixed !important;
  top:var(--qm-window-top,4rem) !important;
  left:var(--qm-window-left,calc(100vw - 36rem)) !important;
  right:auto !important; bottom:auto !important;
  width:var(--qm-window-width,min(960px,calc(100vw - 2rem))) !important;
  height:var(--qm-window-height,min(640px,calc(100vh - 5rem))) !important;
  display:flex !important;
}
#qm-dock-root.qm-dock-collapsed{ display:none !important; }
#qm-dock-header{ cursor:move; touch-action:none; }
#qm-dock-resize-handle{
  position:absolute; right:.25rem; bottom:.25rem; width:1.25rem; height:1.25rem;
  border:0; border-radius:.25rem; padding:0; background:transparent;
  color:var(--muted-foreground, currentcolor); cursor:nwse-resize; opacity:.6; touch-action:none;
}
#qm-dock-resize-handle::after{
  content:""; position:absolute; right:.3rem; bottom:.3rem; width:.5rem; height:.5rem;
  border-right:2px solid currentColor; border-bottom:2px solid currentColor;
}
#qm-dock-resize-handle:hover{ opacity:1; background:var(--accent, rgba(128,128,128,0.15)); }
#qm-dock-root.qm-dock-dragging, #qm-dock-root.qm-dock-resizing{ user-select:none; }
#qm-dock-body{
  scrollbar-width: thin;
  scrollbar-color: var(--border, rgba(128,128,128,0.4)) transparent;
}
#qm-dock-body::-webkit-scrollbar{ width:8px; height:8px; }
#qm-dock-body::-webkit-scrollbar-track{ background:transparent; }
#qm-dock-body::-webkit-scrollbar-thumb{
  background:var(--border, rgba(128,128,128,0.4)); border-radius:4px;
}
#qm-dock-body::-webkit-scrollbar-thumb:hover{ background:var(--muted-foreground, rgba(128,128,128,0.6)); }
.qm-desc-scroll{
  scrollbar-width: thin;
  scrollbar-color: var(--border, rgba(128,128,128,0.4)) transparent;
}
.qm-desc-scroll::-webkit-scrollbar{ width:6px; height:6px; }
.qm-desc-scroll::-webkit-scrollbar-track{ background:transparent; }
.qm-desc-scroll::-webkit-scrollbar-thumb{
  background:var(--border, rgba(128,128,128,0.4)); border-radius:3px;
}
.qm-desc-scroll::-webkit-scrollbar-thumb:hover{ background:var(--muted-foreground, rgba(128,128,128,0.6)); }
.qm-tooltip-wrap{ position:relative; display:inline-flex; }
.qm-tooltip-popover{ display:none; }
.qm-tooltip-wrap:hover .qm-tooltip-popover,
.qm-tooltip-wrap.qm-tooltip-open .qm-tooltip-popover{ display:block; }
.qm-overflow-wrap{ position:relative; display:inline-flex; }
.qm-overflow-menu{ display:none; }
.qm-overflow-wrap.qm-overflow-open .qm-overflow-menu{ display:flex; }
.qm-host-select{
  width:100%; min-width:0; box-sizing:border-box; padding:2px 4px; font:inherit; font-size:12px; cursor:pointer;
  background:var(--input, transparent); color:inherit;
  border:1px solid var(--border, rgba(0,0,0,0.2)); border-radius:var(--radius, 4px);
}
.qm-host-select:disabled{ cursor:default; opacity:.6; }
.qm-host-select:focus-visible{ outline:2px solid var(--ring, var(--border, currentcolor)); outline-offset:1px; }
.qm-host-select--slot{
  font-size:9px; border-radius:3px; background:rgba(255,255,255,0.1); color:#f2f2f2;
  border-color:rgba(255,255,255,0.3);
}
.qm-host-select--slot svg{ width:9px; height:9px; }
@media (max-width:767px){
  #qm-dock-root{
    top:var(--qm-mobile-top,0px) !important; left:0 !important; right:0 !important; bottom:0 !important;
    width:100% !important; height:calc(100dvh - var(--qm-mobile-top,0px)) !important; border-radius:0 !important;
  }
  #qm-dock-header{ cursor:default; touch-action:auto; }
  #qm-dock-resize-handle{ display:none !important; }
  #qm-dock-body{ padding-bottom:max(10px, env(safe-area-inset-bottom)) !important; }
}
`;

const QM_WINDOW_KEY = "marinara.quartermaster.window";
const QM_WINDOW_MARGIN = 12;
const QM_WINDOW_MIN_WIDTH = 320;
const QM_WINDOW_MIN_HEIGHT = 360;
const QM_WINDOW_DEFAULT_WIDTH = 960;
const QM_WINDOW_DEFAULT_HEIGHT = 640;
// Below this measured content width the 3 columns stack vertically instead
// of overlapping — this is also what fixes the ring overflowing into the
// Outfits/Bag columns at the old fixed size, not just a resize nicety.
const QM_DOCK_COLUMNS_STACK_WIDTH = 760;

// UI Size — a CSS zoom factor applied to a wrapper around everything in the
// dock's body except the UI-size row itself (kept at a fixed, predictable
// size so it stays a stable control regardless of the current zoom) and the
// header/resize-handle chrome. zoom (not transform:scale) because it
// affects real layout — content correctly reflows and wraps at its scaled
// size instead of visually stretching past its box — and dock-only per the
// request: the tracker panel (15-panel.js) reads the same QM.state but
// isn't part of this wrapper, so it's unaffected.
const QM_UI_SIZE_KEY = "marinara.quartermaster.uiSize";
const QM_UI_SIZES = { S: 0.85, M: 1, L: 1.2 };
// Independent from QM_UI_SIZES/zoom — this controls the pixel box size of
// outfit portrait thumbnails and item placeholder images specifically, read
// at build time by their card layouts rather than a live CSS zoom, since
// those cards already get rebuilt on every repaint anyway.
const QM_THUMBNAIL_SIZE_KEY = "marinara.quartermaster.thumbnailSize";
const QM_THUMBNAIL_SIZES = { S: 48, M: 72, L: 100 };
// Per-device like UI Size: shows a Delete button straight on item and
// outfit cards (still behind a confirm) instead of only in the "⋯" menu.
const QM_QUICK_DELETE_KEY = "marinara.quartermaster.quickDelete";
// Independent from QM_THUMBNAIL_SIZES above (which still governs item/
// outfit thumbnails, unchanged) — the portrait needs to scale far more
// aggressively per size, since 5 equip-slot-box pairs beside it need real
// vertical room not to overlap at S/M. S stays exactly what it was before;
// M becomes what L used to be; L is double what L used to be.
const QM_PORTRAIT_SCALE = {
  S: QM_THUMBNAIL_SIZES.S / QM_THUMBNAIL_SIZES.M,
  M: QM_THUMBNAIL_SIZES.L / QM_THUMBNAIL_SIZES.M,
  L: (QM_THUMBNAIL_SIZES.L / QM_THUMBNAIL_SIZES.M) * 2,
};
// Cut-corner "gem frame" look for the portrait — shared by both the real
// image and the empty-state placeholder so they read as the same frame
// regardless of which is showing. Border/glow use the theme's own accent
// (var(--primary)), not a fixed brand color, so it matches whatever accent
// the user's actually set in the Engine rather than a hardcoded look.
// Applied to the FRAME (the div wrapping the image/placeholder), not to the
// image/placeholder themselves — clip-path clips a box's descendants along
// with itself, so a child image's square corners are cut away for free
// wherever they'd fall inside the octagon's notches, with no separate
// clip-path needed on the image. The frame's own small padding is what makes
// that backing/mat visible as a ring around the portrait rather than the
// image filling the clipped shape edge-to-edge. Two box-shadow layers: the
// outer glow (unchanged from before) plus a thin inset hairline for a subtle
// "double border" look — same technique, no extra DOM needed for it.
// clipPath is intentionally NOT in this static object — see
// qmPortraitFrameClipPath's own comment for why it has to be a fixed pixel
// value computed per portraitScale instead.
const QM_PORTRAIT_FRAME_STYLE = {
  border: "2px solid var(--primary, #444)",
  padding: "3px",
  background: "color-mix(in srgb, var(--primary, #444) 10%, rgba(0, 0, 0, 0.55))",
  boxShadow:
    "0 0 12px color-mix(in srgb, var(--primary, #444) 45%, transparent), " +
    "inset 0 0 0 1px color-mix(in srgb, var(--primary, #444) 35%, transparent)",
  boxSizing: "border-box",
};

// A percentage-based clip-path inset (the original design) cuts a DIFFERENT
// angle on a non-square box — 12% of a 130px width is a different pixel
// distance than 12% of a 162px height, so the corner cut on a typical
// (taller-than-wide) portrait was never actually 45°. The corner ornaments
// assume a true 45° notch (their own path is drawn against a square 36x36
// viewBox), so a fixed EQUAL pixel inset on both axes is what actually
// matches them, regardless of the portrait's own aspect ratio.
function qmPortraitFrameCutSize(portraitScale) {
  return Math.round(qmClampWindowValue(12 * portraitScale, 8, 18));
}

function qmPortraitFrameClipPath(cut) {
  return (
    `polygon(${cut}px 0, calc(100% - ${cut}px) 0, 100% ${cut}px, ` +
    `100% calc(100% - ${cut}px), calc(100% - ${cut}px) 100%, ${cut}px 100%, ` +
    `0 calc(100% - ${cut}px), 0 ${cut}px)`
  );
}

// Hand-drawn scrollwork corner ornament, designed and iterated visually
// rather than guessed blind — a flat SVG line drawing at ~32px doesn't
// survive freehand coordinate math the way the equip-slot icons didn't
// either. Drawn once in a canonical "top-left-ish" orientation: the dense
// curl detail sits near local (8,8), diagonally inward from local (0,0),
// with two tendrils sweeping out toward (34,2)/(2,34). Every corner reuses this exact same path, oriented by CSS
// transform — see qmBuildPortraitCornerAccent's own comment for why it's
// scale flips, not rotations, and why the specific corner→transform mapping
// below isn't the "obvious" one.
const QM_PORTRAIT_CORNER_PATH =
  "M2 34 C2 16 16 2 34 2 M8 34 C8 20 20 8 34 8 M2 22 C2 22 10 16 10 8 C10 4 8 2 8 2 M22 2 C22 2 16 10 8 10 C4 10 2 8 2 8" +
  " M34 2 C30 6 28 10 28 14 M2 34 C6 30 10 28 14 28";

// scaleX/scaleY (reflections), not rotate(90deg) steps — a true rotation
// would be the "obvious" way to place one ornament at all 4 corners, but
// this path's curl is asymmetric (denser detail on one side), and mirroring
// is what keeps that dense detail pointing in toward the portrait at every
// corner rather than rotating it around to face out toward the corner tip
// at 2 of the 4 positions. The exact mapping (which axis for which corner)
// was arrived at visually, not derived.
const QM_PORTRAIT_CORNER_TRANSFORMS = {
  "top left": "scale(-1, -1)",
  "top right": "scaleY(-1)",
  "bottom left": "scaleX(-1)",
  "bottom right": "none",
};

// sizePx here is deliberately small relative to the frame — anchored 2px
// out from the frame's own edge (well outside the frame's 3px padding), not
// flush with it, so the ornament's outer tips push past the border while
// the dense inner detail (fixed at local ~8,8 regardless of sizePx) lands
// close to the corner rather than reaching deep into the portrait. Lives on
// `wrapper` (a sibling of the clipped `frame`, not a child of it) — anything
// placed inside `frame` itself would be clipped away wherever it fell in one
// of the octagon's cut notches, corners included.
function qmBuildPortraitCornerAccent(corner, sizePx) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 36 36");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML =
    `<path d="${QM_PORTRAIT_CORNER_PATH}" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>` +
    `<circle cx="8" cy="8" r="1.6" fill="currentColor"/>`;
  const offset = "2px";
  Object.assign(svg.style, {
    position: "absolute",
    width: `${sizePx}px`,
    height: `${sizePx}px`,
    color: "var(--primary, #444)",
    pointerEvents: "none",
    transform: QM_PORTRAIT_CORNER_TRANSFORMS[corner],
    top: corner.includes("top") ? offset : "auto",
    bottom: corner.includes("bottom") ? offset : "auto",
    left: corner.includes("left") ? offset : "auto",
    right: corner.includes("right") ? offset : "auto",
  });
  return svg;
}

// Clamped to 20-30px, driven off the portrait's own max width at the current
// Thumbnail Size — there's no single fixed "frame width" to size off of,
// since the real portrait's rendered width varies with its own aspect
// ratio; the max-width QM_PORTRAIT_SCALE already computes is the closest
// stand-in.
function qmPortraitCornerSize(portraitScale) {
  return qmClampWindowValue(Math.round(160 * portraitScale) * 0.16, 20, 30);
}

function qmClampWindowValue(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

// A related but deliberately simpler sibling to the portrait's own frame —
// same theme-colored border + soft glow language, but a plain rounded rect
// (no clip-path cut corners: a compact list row's image/text would bite
// against a cut notch at this size) with small corner dots instead of
// scrollwork — the same accent the portrait frame carried before its own
// curl-ornament upgrade, reused here rather than reinvented.
const QM_ITEM_CARD_FRAME_STYLE = {
  border: "1px solid var(--primary, #444)",
  borderRadius: "var(--radius, 4px)",
  padding: "5px 7px",
  boxShadow: "0 0 6px color-mix(in srgb, var(--primary, #444) 25%, transparent)",
  boxSizing: "border-box",
};

// A hidden item/outfit's card: a dimmed dashed border with no glow, so it
// reads as set aside even when shown outside the Hidden tab.
const QM_HIDDEN_CARD_FRAME_STYLE = {
  border: "1px dashed color-mix(in srgb, var(--muted-foreground, #888) 70%, transparent)",
  boxShadow: "none",
};

// An item/outfit card's description preview scrolls within a fixed cap
// instead of growing the card for a very long description. Used to be
// measured live against a same-row action column's real rendered height
// (three earlier revisions of that, each subtly wrong — see git history if
// this history matters again); that action column no longer exists at all
// now that Edit/Update/Delete collapsed into the "⋯" overflow menu and the
// description runs full width, so there's nothing left to measure against
// — a plain fixed cap is simpler and, with the action column gone, no
// longer trading anything away.
const QM_DESC_LINE_HEIGHT_PX = 14;
// A clothing layer stack's back layers (_buildClothingLayerStack): narrow
// spines tucked partly under the front card or the spine nearer it.
const QM_LAYER_SPINE_WIDTH = 26;
const QM_LAYER_SPINE_OVERLAP = 6;
const QM_CARD_DESC_MAX_HEIGHT_PX = QM_DESC_LINE_HEIGHT_PX * 5;

// Small stroke icons for card chrome (24x24 viewBox, currentColor).
const QM_LOCK_ICON_MARKUP =
  '<rect x="5" y="11" width="14" height="10" rx="2" fill="currentColor"/>' +
  '<path d="M8 11V7a4 4 0 0 1 8 0v4" fill="none" stroke="currentColor" stroke-width="2"/>';
const QM_UNLOCK_ICON_MARKUP =
  '<rect x="5" y="11" width="14" height="10" rx="2" fill="currentColor"/>' +
  '<path d="M8 11V7a4 4 0 0 1 7.7-1.5" fill="none" stroke="currentColor" stroke-width="2"/>';
const QM_TRASH_ICON_MARKUP =
  '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" fill="none" stroke="currentColor" ' +
  'stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';

function qmBuildSmallIcon(markup, sizePx) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(sizePx));
  svg.setAttribute("height", String(sizePx));
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = markup;
  svg.style.flexShrink = "0";
  return svg;
}

// The small uppercase tag beside a card's name ("Equipped", "Hidden").
function qmBuildCardBadge(text, color) {
  const badge = document.createElement("span");
  badge.textContent = text;
  Object.assign(badge.style, {
    fontSize: "10px",
    fontWeight: "600",
    color,
    textTransform: "uppercase",
    letterSpacing: "0.02em",
    whiteSpace: "nowrap",
  });
  return badge;
}

// A card's name on a row of its own, under the buttons: up to two lines, the
// full name on hover, and a click or tap shows all of it (and again folds it).
function qmBuildCardName(text) {
  const name = document.createElement("div");
  name.textContent = text;
  name.title = text;
  const folded = { display: "-webkit-box", webkitLineClamp: "2", webkitBoxOrient: "vertical", overflow: "hidden" };
  Object.assign(name.style, { fontWeight: "600", wordBreak: "break-word", cursor: "pointer", ...folded });
  // A toggle for the keyboard too: focusable, says whether it's unfolded, Enter or Space unfolds it.
  name.setAttribute("role", "button");
  name.tabIndex = 0;
  name.setAttribute("aria-expanded", "false");
  let open = false;
  const toggle = () => {
    open = !open;
    name.setAttribute("aria-expanded", String(open));
    Object.assign(name.style, open ? { display: "block", overflow: "visible" } : folded);
  };
  name.addEventListener("click", toggle);
  name.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    toggle();
  });
  return name;
}

function qmBuildCardCornerDot(corner) {
  const dot = document.createElement("span");
  dot.setAttribute("aria-hidden", "true");
  const edge = 5;
  const offset = "-2px";
  Object.assign(dot.style, {
    position: "absolute",
    width: `${edge}px`,
    height: `${edge}px`,
    background: "var(--primary, #444)",
    opacity: "0.75",
    transform: "rotate(45deg)",
    pointerEvents: "none",
    top: corner.includes("top") ? offset : "auto",
    bottom: corner.includes("bottom") ? offset : "auto",
    left: corner.includes("left") ? offset : "auto",
    right: corner.includes("right") ? offset : "auto",
  });
  return dot;
}

// "The persona" (the export route's own fallback when there's no active
// persona) collapses to an empty slug, which the caller treats as "leave it
// out of the filename" rather than downloading a file literally named
// "the-persona".
function qmFilenameSafe(text) {
  const slug = (typeof text === "string" ? text : "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug === "the-persona" ? "" : slug;
}

function qmReadUiSize() {
  try {
    const stored = window.localStorage.getItem(QM_UI_SIZE_KEY);
    if (stored && QM_UI_SIZES[stored]) return stored;
  } catch {
    // A blocked storage read falls back to the default size.
  }
  return "M";
}

function qmWriteUiSize(size) {
  try {
    window.localStorage.setItem(QM_UI_SIZE_KEY, size);
  } catch {
    // Persisting is a convenience; the session still works without it.
  }
}

function qmReadQuickDelete() {
  try {
    return window.localStorage.getItem(QM_QUICK_DELETE_KEY) === "1";
  } catch {
    return false;
  }
}

function qmWriteQuickDelete(enabled) {
  try {
    window.localStorage.setItem(QM_QUICK_DELETE_KEY, enabled ? "1" : "0");
  } catch {
    // Persisting is a convenience; the session still works without it.
  }
}

function qmReadThumbnailSize() {
  try {
    const stored = window.localStorage.getItem(QM_THUMBNAIL_SIZE_KEY);
    if (stored && QM_THUMBNAIL_SIZES[stored]) return stored;
  } catch {
    // A blocked storage read falls back to the default size.
  }
  return "M";
}

function qmWriteThumbnailSize(size) {
  try {
    window.localStorage.setItem(QM_THUMBNAIL_SIZE_KEY, size);
  } catch {
    // Persisting is a convenience; the session still works without it.
  }
}

const QM_COLUMN_COLLAPSED_KEY = "marinara.quartermaster.columnCollapsed";
const QM_COLUMN_KEYS = ["outfits", "equipped", "bag"];
// The flex value each column uses when expanded — matches what each
// column's own Object.assign(...style, {flex: ...}) already set at
// creation (Equipped is wider since the portrait ring needs the room), so
// collapsing/expanding restores exactly the original proportions rather
// than a guessed one. Collapsed columns get a fixed narrow basis instead
// (see _applySectionHeaders) so the OTHER columns' own flex naturally
// absorbs the reclaimed width — a real horizontal collapse, not just
// hiding content inside a column that stays its full original width.
const QM_COLUMN_EXPANDED_FLEX = { outfits: "1", equipped: "1.6", bag: "1" };
const QM_COLUMN_COLLAPSED_WIDTH = 40;

// Sub-tabs within the Bag column, splitting one flat list into three so a
// chat with a lot of stuff isn't one giant scroll. A stored location wins
// over defaultSlot when both apply (an item stashed in a closet stays
// "Stored" even if it's also wearable) — location is the more specific,
// deliberately-set fact in that case, so it takes priority.
const QM_BAG_TABS = [
  { key: "items", label: "Items" },
  { key: "wearables", label: "Wearables" },
  { key: "stored", label: "Stored" },
  { key: "hidden", label: "Hidden" },
];
// A hidden item lists under Hidden, and also under its usual tab when the
// chat's "Hidden items only in the Hidden tab" setting is off.
function qmItemMatchesBagTab(item, tab, hiddenOnlyInHiddenTab = true) {
  if (tab === "hidden") return item.hidden === true;
  if (item.hidden === true && hiddenOnlyInHiddenTab) return false;
  const stored = item.location.startsWith("stored:");
  if (tab === "stored") return stored;
  if (stored) return false;
  return tab === "wearables" ? Boolean(item.defaultSlot) : !item.defaultSlot;
}

// Tracks whichever "tap-opened" popover (an info tooltip, a card's overflow
// menu) is currently open -- at most one at a time, whatever kind -- so one
// document-level click listener can close it when the next click lands
// anywhere else. Both popover kinds share this: opening one always closes
// whatever else was open first.
let qmOpenPopover = null; // { wrapper, openClass } | null
let qmPopoverDocumentListenerBound = false;
function qmClosePopover() {
  if (qmOpenPopover) qmOpenPopover.wrapper.classList.remove(qmOpenPopover.openClass);
  qmOpenPopover = null;
}
function qmBindPopoverDocumentListener() {
  if (qmPopoverDocumentListenerBound || typeof document === "undefined") return;
  qmPopoverDocumentListenerBound = true;
  document.addEventListener("click", () => qmClosePopover());
}
// `onOpen`, when given, runs after the popover's now-visible via
// requestAnimationFrame (so it has real layout to measure) -- used to clamp
// it back inside the dock's own bounds, see qmClampPopoverToContainer.
function qmTogglePopover(wrapper, openClass, event, onOpen) {
  event.stopPropagation();
  const alreadyOpen = qmOpenPopover && qmOpenPopover.wrapper === wrapper;
  qmClosePopover();
  if (!alreadyOpen) {
    wrapper.classList.add(openClass);
    qmOpenPopover = { wrapper, openClass };
    if (onOpen) requestAnimationFrame(onOpen);
  }
}

// Re-measures `popoverEl` against `containerEl` (the dock's own scrollable
// body -- the ask is "stay inside the dock," not just the browser viewport)
// and flips whichever edge it would otherwise clip through. Resets to
// `defaults` first so a stale flip from a previous open never carries over
// to this one (a different trigger, or the dock having since been resized).
// This is why #qm-dock-body's own overflow:auto used to visibly clip these:
// a position:absolute descendant is still clipped by the nearest ancestor
// whose overflow isn't "visible," regardless of which direction it grows.
function qmClampPopoverToContainer(popoverEl, containerEl, defaults) {
  Object.assign(popoverEl.style, defaults);
  if (!containerEl) return;
  const containerRect = containerEl.getBoundingClientRect();
  const rect = popoverEl.getBoundingClientRect();
  if (rect.right > containerRect.right) {
    popoverEl.style.left = "auto";
    popoverEl.style.right = "0";
  } else if (rect.left < containerRect.left) {
    popoverEl.style.left = "0";
    popoverEl.style.right = "auto";
  }
  if (rect.bottom > containerRect.bottom) {
    popoverEl.style.top = "auto";
    popoverEl.style.bottom = "100%";
  }
}

const QM_ITEM_IMAGE_SOURCE_LABELS = {
  uploaded: "Uploaded filename",
  generated: "Generated filename",
  name: "Matched by name",
};
const QM_UNLINK_IMAGE_HELP = "Go back to matching this item's name. The image file isn't deleted.";

// An item image's details (QM.state.itemImageInfo) as label/file lines, for a
// bag card's [i] and the item editor's image line. Empty when the item shows
// no image and has none saved.
function qmItemImageDetailLines(info) {
  const lines = [];
  if (info.savedMissing) lines.push({ label: "Saved file missing", file: info.savedFile });
  if (info.file) lines.push({ label: QM_ITEM_IMAGE_SOURCE_LABELS[info.source] ?? "Matched by name", file: info.file });
  return lines;
}

// Fills a details box at most once per request: a slower, older answer never
// replaces a newer one for the same box.
const qmImageDetailRequests = new WeakMap();

// Closes the item editor's Delete/Unlink choice, dropping any details still loading for it.
function qmHideItemImageRemoveChoice(box) {
  qmImageDetailRequests.delete(box);
  box.style.display = "none";
  box.replaceChildren();
}

function qmReadColumnCollapsed() {
  const result = { outfits: false, equipped: false, bag: false };
  try {
    const stored = JSON.parse(window.localStorage.getItem(QM_COLUMN_COLLAPSED_KEY) || "null");
    if (stored && typeof stored === "object") {
      for (const key of QM_COLUMN_KEYS) {
        if (typeof stored[key] === "boolean") result[key] = stored[key];
      }
    }
  } catch {
    // A blocked or stale storage value falls back to every column expanded.
  }
  return result;
}

function qmWriteColumnCollapsed(state) {
  try {
    window.localStorage.setItem(QM_COLUMN_COLLAPSED_KEY, JSON.stringify(state));
  } catch {
    // Persisting is a convenience; the session still works without it.
  }
}

function qmReadWindowGeometry() {
  try {
    const stored = JSON.parse(window.localStorage.getItem(QM_WINDOW_KEY) || "null");
    if (stored && [stored.left, stored.top, stored.width, stored.height].every((value) => Number.isFinite(value))) {
      return stored;
    }
  } catch {
    // A blocked or stale storage value falls back to the default placement.
  }
  return null;
}

function qmWriteWindowGeometry(geometry) {
  try {
    window.localStorage.setItem(QM_WINDOW_KEY, JSON.stringify(geometry));
  } catch {
    // Persisting is a convenience; the session still works without it.
  }
}

function qmEnsureDockStyle() {
  if (document.getElementById(QM_DOCK_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = QM_DOCK_STYLE_ID;
  style.textContent = QM_DOCK_STYLE;
  (document.head || document.body).appendChild(style);
}

QM.dock = {
  isOpenFlag: false,
  unsubscribe: null,
  root: null,
  header: null,
  body: null,
  columns: null,
  zoomWrapper: null,
  uiSizeButtons: null,
  thumbnailSizeButtons: null,
  errorNode: null,
  feedSelect: null,
  imageConnectionSelect: null,
  itemPromptTextarea: null,
  outfitPromptTextarea: null,
  settingsSection: null,
  inventoryView: null,
  settingsView: null,
  viewTabButtons: null,
  underwearToggle: null,
  armorToggle: null,
  weaponsToggle: null,
  replaceRealAvatarToggle: null,
  hiddenSettingControls: null,
  restoreInventoryButton: null,
  recentChangesContainer: null,
  pendingSection: null,
  pendingList: null,
  _pendingLabel: null,
  recentUpdateChevron: null,
  recentUpdateCountBadge: null,
  equippedContainer: null,
  outfitsContainer: null,
  listContainer: null,
  portraitWrapper: null,
  portraitImage: null,
  portraitPlaceholder: null,
  portraitCorners: null,
  portraitFrame: null,
  connectorSvg: null,
  equippedSlotBoxRefs: null,
  // Inner clothing slot -> the layer the user brought to the front of its
  // stack; until then it defaults per _clothingFrontSlot. Cleared on close.
  _clothingFront: {},
  // The pending front-card switch to animate on the next build, if any.
  _clothingFrontMove: null,
  geometry: qmReadWindowGeometry(),
  bodyWidth: QM_WINDOW_DEFAULT_WIDTH,
  uiSize: qmReadUiSize(),
  thumbnailSize: qmReadThumbnailSize(),
  quickDelete: qmReadQuickDelete(),
  // Top-level dock view: the 3-column inventory grid (plus Recent Agent
  // Update above it) or the restructured Settings groups. A session-only UI
  // preference, same as bagTab/recentUpdateExpanded below — not reset on
  // chat switch, unlike geometry/uiSize which are worth persisting for real.
  activeView: "inventory",
  // Collapsed by default to keep the dock compact.
  recentUpdateExpanded: false,
  // Which equip slot's picker is open, if any — set by clicking a slot box,
  // cleared by picking an item, clicking the same slot again, closing the
  // dock, or switching chats (see close()/QM.state.setChat's own reset).
  selectedSlot: null,
  itemEditorBackdrop: null,
  outfitEditorBackdrop: null,
  saveOutfitBackdrop: null,
  wardrobeBuilderBackdrop: null,
  imageGenBackdrop: null,
  addItemBackdrop: null,
  _itemEditorUnsubscribe: null,
  bagSearchQuery: "",
  bagSearchMode: "name",
  bagSearchInput: null,
  bagSearchModeButtons: null,
  bagTab: "items",
  bagTabButtons: null,
  outfitSearchQuery: "",
  outfitSearchInput: null,
  columnCollapsed: qmReadColumnCollapsed(),
  // How much window width was reclaimed the last time each column
  // collapsed, so expanding it again can hand back exactly that much
  // rather than re-measuring (the column's own rendered width while
  // collapsed is just the fixed strip width, not useful for a restore).
  columnCollapseDelta: { outfits: 0, equipped: 0, bag: 0 },
  sectionHeaders: null,
  sectionBodies: null,
  _windowBound: false,
  _outsideClickBound: false,
  _interaction: null,
  _boundsObserver: null,
  _bodyObserver: null,

  // Every DOM node _paint/_ensureRoot cache on `this` so a repaint can find
  // and update them without rebuilding — cleared together whenever the root
  // is rebuilt or there's no chat to show, since a stale reference into a
  // detached tree is worse than none.
  _resetCachedNodes() {
    this._closeItemEditor();
    this._closeOutfitEditor();
    this._closeSaveOutfitModal();
    this._closeAddItemModal();
    this._closeWardrobeBuilder();
    this._closeImageGenModal();
    this._closeMissingImages();
    this._closeKits();
    this.columns = null;
    this.zoomWrapper = null;
    this.uiSizeButtons = null;
    this.thumbnailSizeButtons = null;
    this.errorNode = null;
    this.feedSelect = null;
    this.imageConnectionSelect = null;
    this.itemPromptTextarea = null;
    this.outfitPromptTextarea = null;
    this.settingsSection = null;
    this.inventoryView = null;
    this.settingsView = null;
    this.viewTabButtons = null;
    this.underwearToggle = null;
    this.armorToggle = null;
    this.weaponsToggle = null;
    this.replaceRealAvatarToggle = null;
    this.hiddenSettingControls = null;
    this.restoreInventoryButton = null;
    this.recentChangesContainer = null;
    this.pendingSection = null;
    this.pendingList = null;
    this._pendingLabel = null;
    this.equippedContainer = null;
    this.outfitsContainer = null;
    this.listContainer = null;
    this.portraitWrapper = null;
    this.portraitImage = null;
    this.portraitPlaceholder = null;
    this.portraitCorners = null;
    this.portraitFrame = null;
    this.connectorSvg = null;
    this.equippedSlotBoxRefs = null;
    this.bagSearchInput = null;
    this.bagSearchModeButtons = null;
    this.bagTabButtons = null;
    this.outfitSearchInput = null;
    this.sectionHeaders = null;
    this.sectionBodies = null;
    this.recentUpdateChevron = null;
    this.recentUpdateCountBadge = null;
  },

  isOpen() {
    return this.isOpenFlag;
  },

  toggle() {
    if (this.isOpenFlag) this.close();
    else this.openPanel();
  },

  openPanel() {
    this.isOpenFlag = true;
    QM.retryFailedImages();
    this._ensureRoot();
    this.root.classList.remove("qm-dock-collapsed");
    this._syncToggles();
    this.syncGeometry();
    if (!this.unsubscribe) {
      this.unsubscribe = QM.state.subscribe(() => this._paint());
      // Picks up server-side changes from the tracker agent via the
      // Engine's own generation-complete event — see QM.state.startPolling's
      // comment.
      QM.state.startPolling();
    }
    QM.state.ensureLoaded();
    this._paint();
    this._resumeWardrobe();
  },

  close() {
    this.isOpenFlag = false;
    this._kitOfferChecked = null;
    this._kitOfferFailed = null;
    this._kitOfferToken = (this._kitOfferToken ?? 0) + 1;
    this.selectedSlot = null;
    this._clothingFront = {};
    this._clothingFrontMove = null;
    this._closeItemEditor();
    this._closeOutfitEditor();
    this._closeSaveOutfitModal();
    this._closeAddItemModal();
    this._closeWardrobeBuilder();
    this._closeImageGenModal();
    this._closeMissingImages();
    this._closeKits();
    if (this.root) this.root.classList.add("qm-dock-collapsed");
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
      QM.state.stopPolling();
    }
    this._syncToggles();
  },

  _syncToggles() {
    for (const button of document.querySelectorAll(".qm-launch")) {
      button.setAttribute("aria-pressed", this.isOpenFlag ? "true" : "false");
    }
  },

  isMobile() {
    return window.matchMedia("(max-width: 767px)").matches;
  },

  // The live roleplay chat area, not the viewport — keeps the dock from
  // drifting over the composer or off past the sidebar. Same selectors
  // Beholder's dock uses against this same host.
  getChatBounds() {
    const areas = Array.from(document.querySelectorAll(".rpg-chat-area"))
      .map((element) => element.getBoundingClientRect())
      .filter((rect) => rect.width > 1 && rect.height > 1)
      .sort((left, right) => right.width * right.height - left.width * left.height);
    const rect = areas[0] || { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
    const topbar = document.querySelector('[data-component="TopBar"], header.mari-topbar');
    const topbarBottom = topbar ? topbar.getBoundingClientRect().bottom : rect.top;
    const top = Math.min(rect.bottom, Math.max(rect.top, topbarBottom));
    return { left: rect.left, top, right: rect.right, bottom: rect.bottom };
  },

  applyGeometry(geometry) {
    if (!this.root) return;
    this.root.style.setProperty("--qm-window-left", `${Math.round(geometry.left)}px`);
    this.root.style.setProperty("--qm-window-top", `${Math.round(geometry.top)}px`);
    this.root.style.setProperty("--qm-window-width", `${Math.round(geometry.width)}px`);
    this.root.style.setProperty("--qm-window-height", `${Math.round(geometry.height)}px`);
  },

  syncGeometry() {
    if (!this.root) return;
    const bounds = this.getChatBounds();
    this.root.style.setProperty("--qm-mobile-top", `${Math.round(bounds.top)}px`);
    if (this.isMobile()) return;

    const availableWidth = Math.max(1, bounds.right - bounds.left);
    const availableHeight = Math.max(1, bounds.bottom - bounds.top);
    const margin = Math.min(QM_WINDOW_MARGIN, availableWidth / 4, availableHeight / 4);
    const maxWidth = Math.max(1, availableWidth - margin * 2);
    const maxHeight = Math.max(1, availableHeight - margin * 2);
    const minWidth = Math.min(QM_WINDOW_MIN_WIDTH, maxWidth);
    const minHeight = Math.min(QM_WINDOW_MIN_HEIGHT, maxHeight);
    const width = qmClampWindowValue(this.geometry?.width ?? QM_WINDOW_DEFAULT_WIDTH, minWidth, maxWidth);
    const height = qmClampWindowValue(this.geometry?.height ?? QM_WINDOW_DEFAULT_HEIGHT, minHeight, maxHeight);
    const defaultLeft = bounds.right - margin - width;
    const defaultTop = bounds.top + margin;
    const left = qmClampWindowValue(
      this.geometry?.left ?? defaultLeft,
      bounds.left + margin,
      bounds.right - margin - width,
    );
    const top = qmClampWindowValue(
      this.geometry?.top ?? defaultTop,
      bounds.top + margin,
      bounds.bottom - margin - height,
    );
    this.geometry = { left, top, width, height };
    this.applyGeometry(this.geometry);
  },

  observeChatBounds() {
    if (typeof ResizeObserver !== "function") return;
    this._boundsObserver?.disconnect();
    this._boundsObserver = new ResizeObserver(() => this.syncGeometry());
    const area = Array.from(document.querySelectorAll(".rpg-chat-area")).find((element) => {
      const rect = element.getBoundingClientRect();
      return rect.width > 1 && rect.height > 1;
    });
    if (area) this._boundsObserver.observe(area);
    const main = document.querySelector(".mari-main");
    if (main && main !== area) this._boundsObserver.observe(main);
  },

  // Tracks the dock's own content width so the columns/ring can reflow as
  // it's resized, independent of the chat-bounds observer above (which
  // tracks where the dock is ALLOWED to be, not how wide it currently is).
  observeBodyWidth() {
    if (typeof ResizeObserver !== "function" || !this.body) return;
    this._bodyObserver?.disconnect();
    this._bodyObserver = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect?.width;
      if (!width || Math.abs(width - this.bodyWidth) < 4) return;
      this.bodyWidth = width;
      this._applyResponsiveLayout();
    });
    this._bodyObserver.observe(this.body);
  },

  _zoomFactor() {
    return QM_UI_SIZES[this.uiSize] || 1;
  },

  // QM_DOCK_COLUMNS_STACK_WIDTH is calibrated assuming all three columns are
  // showing their full expanded share; a collapsed column only needs its
  // fixed narrow-strip width, not that share, so each currently-collapsed
  // column lowers the threshold by the gap between the two. Without this,
  // collapsing more than one column (which deliberately shrinks the window
  // to match — see _toggleColumnCollapsed) could trip the "not enough room,
  // stack them vertically" fallback even though everything still visible
  // comfortably fits in a row.
  _columnsStackThreshold() {
    const flexSum = QM_COLUMN_KEYS.reduce((sum, key) => sum + Number(QM_COLUMN_EXPANDED_FLEX[key]), 0);
    let threshold = QM_DOCK_COLUMNS_STACK_WIDTH;
    for (const key of QM_COLUMN_KEYS) {
      if (!this.columnCollapsed[key]) continue;
      const fairShare = QM_DOCK_COLUMNS_STACK_WIDTH * (Number(QM_COLUMN_EXPANDED_FLEX[key]) / flexSum);
      threshold -= Math.max(0, fairShare - QM_COLUMN_COLLAPSED_WIDTH);
    }
    return threshold;
  },

  _isColumnsStacked() {
    if (!this.columns) return false;
    return this.bodyWidth < this._columnsStackThreshold() * this._zoomFactor();
  },

  // Cheap re-layout that doesn't touch QM.state — just toggles flex
  // direction on the stable, cached column/ring containers based on the
  // last measured body width. The ring's own middleRow is rebuilt on every
  // state repaint anyway (_buildEquippedSection), so it just reads
  // this.bodyWidth fresh each time rather than needing a matching toggle
  // here. Thresholds scale by the current zoom factor: at UI Size L,
  // zoomed content needs more real (unzoomed) body pixels to fit the same
  // logical layout, so the stack point has to move out to match, or L would
  // stack sooner than it actually needs to.
  _applyResponsiveLayout() {
    // _applySectionHeaders owns the flexDirection decision too (see its own
    // comment) — it needs the same collapse-aware threshold this function
    // used to compute on its own with a plain flat one, so there's now a
    // single, consistent place that decides it instead of two call sites
    // that could disagree about whether the layout should be stacked.
    this._applySectionHeaders();
    if (this.equippedContainer) {
      this.equippedContainer.replaceChildren(this._buildEquippedSection());
      requestAnimationFrame(() => this._updateConnectorLines());
    }
  },

  resizeBy(deltaWidth, deltaHeight) {
    if (this.isMobile()) return;
    this.syncGeometry();
    const bounds = this.getChatBounds();
    const geometry = this.geometry;
    if (!geometry) return;
    const margin = Math.min(QM_WINDOW_MARGIN, (bounds.right - bounds.left) / 4, (bounds.bottom - bounds.top) / 4);
    const maxWidth = Math.max(1, bounds.right - margin - geometry.left);
    const maxHeight = Math.max(1, bounds.bottom - margin - geometry.top);
    this.geometry = {
      ...geometry,
      width: qmClampWindowValue(geometry.width + deltaWidth, Math.min(QM_WINDOW_MIN_WIDTH, maxWidth), maxWidth),
      height: qmClampWindowValue(geometry.height + deltaHeight, Math.min(QM_WINDOW_MIN_HEIGHT, maxHeight), maxHeight),
    };
    this.applyGeometry(this.geometry);
    qmWriteWindowGeometry(this.geometry);
  },

  // Pointerdown-driven move (header) or resize (corner handle). Ported from
  // Beholder's dock almost verbatim — same host, same problem.
  startInteraction(kind, event) {
    if (this.isMobile() || event.button !== 0 || !this.root) return;
    const target = event.target instanceof Element ? event.target : null;
    if (kind === "move" && target?.closest("button, input, label, select, textarea, a")) return;
    event.preventDefault();
    this._interaction?.();

    const pointerId = event.pointerId;
    const startRect = this.root.getBoundingClientRect();
    const start = {
      x: event.clientX,
      y: event.clientY,
      left: startRect.left,
      top: startRect.top,
      width: startRect.width,
      height: startRect.height,
    };
    const previousCursor = document.body.style.cursor;
    const previousUserSelect = document.body.style.userSelect;
    document.body.style.cursor = kind === "move" ? "move" : "nwse-resize";
    document.body.style.userSelect = "none";
    this.root.classList.add(kind === "move" ? "qm-dock-dragging" : "qm-dock-resizing");

    const onMove = (moveEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      const bounds = this.getChatBounds();
      const margin = Math.min(QM_WINDOW_MARGIN, (bounds.right - bounds.left) / 4, (bounds.bottom - bounds.top) / 4);
      const deltaX = moveEvent.clientX - start.x;
      const deltaY = moveEvent.clientY - start.y;
      if (kind === "move") {
        const left = qmClampWindowValue(start.left + deltaX, bounds.left + margin, bounds.right - margin - start.width);
        const top = qmClampWindowValue(start.top + deltaY, bounds.top + margin, bounds.bottom - margin - start.height);
        this.geometry = { left, top, width: start.width, height: start.height };
      } else {
        const maxWidth = Math.max(1, bounds.right - margin - start.left);
        const maxHeight = Math.max(1, bounds.bottom - margin - start.top);
        this.geometry = {
          left: start.left,
          top: start.top,
          width: qmClampWindowValue(start.width + deltaX, Math.min(QM_WINDOW_MIN_WIDTH, maxWidth), maxWidth),
          height: qmClampWindowValue(start.height + deltaY, Math.min(QM_WINDOW_MIN_HEIGHT, maxHeight), maxHeight),
        };
      }
      this.applyGeometry(this.geometry);
    };

    const finish = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousUserSelect;
      this.root?.classList.remove("qm-dock-dragging", "qm-dock-resizing");
      if (this.geometry) qmWriteWindowGeometry(this.geometry);
      this._interaction = null;
    };
    const onEnd = (endEvent) => {
      if (endEvent.pointerId === pointerId) finish();
    };
    this._interaction = finish;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
  },

  _ensureRoot() {
    if (this.root && document.body.contains(this.root)) return;
    qmEnsureDockStyle();

    const root = document.createElement("div");
    root.id = "qm-dock-root";
    root.className = "qm-dock-collapsed";
    Object.assign(root.style, {
      flexDirection: "column",
      background: "var(--popover, #fff)",
      color: "var(--popover-foreground, #1a1a1a)",
      border: "1px solid var(--border, rgba(0,0,0,0.15))",
      borderRadius: "var(--radius, 8px)",
      boxShadow: "0 8px 24px rgba(0,0,0,0.25)",
      fontFamily: "system-ui, sans-serif",
      fontSize: "13px",
      zIndex: "9999",
      overflow: "hidden",
    });

    const header = document.createElement("div");
    header.id = "qm-dock-header";
    Object.assign(header.style, {
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      padding: "8px 10px",
      borderBottom: "1px solid var(--border, rgba(0,0,0,0.1))",
      fontWeight: "600",
      flexShrink: "0",
    });
    const title = document.createElement("span");
    title.textContent = "Quartermaster";
    const closeButton = QM.button("×", { bg: QM_COLOR_DANGER, fg: QM_COLOR_DANGER_FG });
    closeButton.setAttribute("aria-label", "Close Quartermaster");
    Object.assign(closeButton.style, { fontSize: "14px", lineHeight: "1", padding: "2px 8px" });
    closeButton.addEventListener("click", () => this.close());
    header.append(title, closeButton);
    header.addEventListener("pointerdown", (event) => this.startInteraction("move", event));

    const body = document.createElement("div");
    body.id = "qm-dock-body";
    Object.assign(body.style, {
      padding: "10px",
      overflowY: "auto",
      flex: "1",
      minHeight: "0",
    });

    const resizeHandle = document.createElement("button");
    resizeHandle.type = "button";
    resizeHandle.id = "qm-dock-resize-handle";
    resizeHandle.title = "Resize Quartermaster";
    resizeHandle.setAttribute("aria-label", "Resize Quartermaster");
    resizeHandle.addEventListener("pointerdown", (event) => this.startInteraction("resize", event));
    resizeHandle.addEventListener("keydown", (event) => {
      const step = event.shiftKey ? 48 : 16;
      const delta = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
      }[event.key];
      if (!delta) return;
      event.preventDefault();
      this.resizeBy(delta[0], delta[1]);
    });

    root.append(header, body, resizeHandle);
    document.body.appendChild(root);
    this.root = root;
    this.header = header;
    this.body = body;
    // A fresh body element means everything built for a previous root no
    // longer exists.
    this._resetCachedNodes();

    this.observeChatBounds();
    this.observeBodyWidth();
    if (!this._windowBound) {
      this._windowBound = true;
      let frame = 0;
      window.addEventListener("resize", () => {
        if (frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          this.syncGeometry();
        });
      });
    }
    if (!this._outsideClickBound) {
      this._outsideClickBound = true;
      // Matches most other Marinara menus (and the original extension):
      // clicking anywhere outside the open dock closes it. Capture phase so
      // an intervening stopPropagation() elsewhere in the host can't hide a
      // click from this; pointerdown (not click) to match the drag/resize
      // handlers' own event choice and to close as soon as the press lands,
      // not after it releases. Two exclusions: mid-drag/resize (this
      // .root.contains would be true anyway since the pointer started
      // inside, but this also covers a resize handle drag that ends outside
      // the dock's own bounds), and the toolbar launch button itself — its
      // own click handler already toggles, so also closing here would
      // close-then-immediately-reopen instead of just toggling once. A press
      // in an Engine picker or confirm opened from the dock doesn't close it
      // either (qmInEngineLayer).
      document.addEventListener(
        "pointerdown",
        (event) => {
          if (!this.isOpenFlag || this._interaction || !this.root) return;
          const target = event.target instanceof Element ? event.target : null;
          if (!target || this.root.contains(target) || target.closest(".qm-launch") || qmInEngineLayer(target)) return;
          this.close();
        },
        true,
      );
    }
  },

  // Rebuilds only what changed. Forms are built once and left alone on every
  // repaint — rebuilding them on every add/delete/quantity change was wiping
  // out whatever the user had already typed, since a fresh <input> has no
  // value.
  _paint() {
    if (!this.body || !this.isOpenFlag) return;
    // Once per chat while the dock is open (17-kits.js).
    if (QM.state.chatId) this._maybeOfferKits();

    if (!QM.state.chatId) {
      this.body.replaceChildren(QM.textNode("No active chat."));
      this._resetCachedNodes();
      return;
    }

    if (!this.zoomWrapper || !this.body.contains(this.zoomWrapper)) {
      // Outside the zoom wrapper, so it stays a fixed-size, stable control
      // no matter what size it's currently set to.
      const uiSizeRow = this._buildUiSizeRow();
      const thumbnailSizeRow = this._buildThumbnailSizeRow();
      const sizeControlsRow = document.createElement("div");
      Object.assign(sizeControlsRow.style, {
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: "12px",
        marginBottom: "8px",
        flexShrink: "0",
      });
      // Kits… (17-kits.js) sits at the right end of this row.
      const kitsButton = QM.button("Kits…", { border: true });
      Object.assign(kitsButton.style, { marginLeft: "auto", padding: "2px 10px", fontSize: "11px" });
      kitsButton.addEventListener("click", () => this._openKits());
      sizeControlsRow.append(uiSizeRow, thumbnailSizeRow, kitsButton);

      this.zoomWrapper = document.createElement("div");

      this.errorNode = QM.textNode("");
      this.errorNode.style.color = QM_COLOR_DANGER;
      this.errorNode.style.display = "none";

      // Top-level Inventory/Settings switch — same active/inactive
      // background-swap idiom as QM_BAG_TABS, not the bordered
      // section-header style used by the 3 columns below.
      const viewTabRow = document.createElement("div");
      Object.assign(viewTabRow.style, { display: "flex", gap: "4px", marginBottom: "8px" });
      this.viewTabButtons = {};
      for (const [key, label] of [
        ["inventory", "Inventory"],
        ["settings", "Settings"],
      ]) {
        const button = QM.button(label);
        Object.assign(button.style, { flex: "1", padding: "4px 8px" });
        button.addEventListener("click", () => {
          if (this.activeView === key) return;
          this.activeView = key;
          this._applyActiveView();
        });
        this.viewTabButtons[key] = button;
        viewTabRow.appendChild(button);
      }

      this.settingsSection = this._buildSettingsSection();

      // Built once and cached — the ring layout re-inserts this same node on
      // every repaint instead of rebuilding it, so equipping/unequipping
      // something doesn't reset or reload the portrait <img>.
      this.portraitWrapper = this._buildPortrait();

      const columns = document.createElement("div");
      columns.id = "qm-dock-columns";
      Object.assign(columns.style, {
        display: "flex",
        gap: "12px",
        alignItems: "flex-start",
        flexDirection: this.bodyWidth < QM_DOCK_COLUMNS_STACK_WIDTH * this._zoomFactor() ? "column" : "row",
      });
      this.columns = columns;

      // Left: Outfits. Center: portrait ring. Right: Bag/Inventory. Each
      // column's header (_buildSectionHeader) is bordered/clickable and
      // toggles that column's own body wrapper — see that method's own
      // comment for why the live count and the collapse toggle share one
      // element instead of being two separate headers.
      const outfitsColumn = document.createElement("div");
      Object.assign(outfitsColumn.style, { flex: "1", minWidth: "0", width: "100%" });
      this.outfitsContainer = document.createElement("div");
      const outfitSearchRow = this._buildOutfitSearchRow();
      const outfitsBody = document.createElement("div");
      outfitsBody.append(outfitSearchRow, this.outfitsContainer);
      outfitsColumn.append(this._buildSectionHeader("outfits", "Outfits", outfitsBody, outfitsColumn), outfitsBody);

      const equippedColumn = document.createElement("div");
      Object.assign(equippedColumn.style, { flex: "1.6", minWidth: "0", width: "100%" });
      this.equippedContainer = document.createElement("div");
      const equippedBody = document.createElement("div");
      equippedBody.appendChild(this.equippedContainer);
      equippedColumn.append(
        this._buildSectionHeader("equipped", "Equipped", equippedBody, equippedColumn),
        equippedBody,
      );

      const bagColumn = document.createElement("div");
      Object.assign(bagColumn.style, { flex: "1", minWidth: "0", width: "100%" });
      const bagSearchRow = this._buildBagSearchRow();
      const bagTabRow = this._buildBagTabRow();
      this.listContainer = document.createElement("div");
      const bagBody = document.createElement("div");
      bagBody.append(bagSearchRow, bagTabRow, this.listContainer);
      bagColumn.append(this._buildSectionHeader("bag", "Bag", bagBody, bagColumn), bagBody);

      columns.append(outfitsColumn, equippedColumn, bagColumn);

      // Inventory view: Pending Item Changes and Recent Item Updates (moved into the slot the old
      // Settings accordion used to occupy) above the 3-column grid. Settings
      // view: the regrouped settings content. Visibility toggled by
      // _applyActiveView, not rebuilt on every tab switch.
      this.inventoryView = document.createElement("div");
      this.inventoryView.append(this._buildPendingSection(), this._buildRecentUpdateSection(), columns);
      this.settingsView = this.settingsSection;

      this.zoomWrapper.append(this.errorNode, viewTabRow, this.inventoryView, this.settingsView);
      this.body.replaceChildren(sizeControlsRow, this.zoomWrapper);
      this._applyActiveView();
      this._applySectionHeaders();
      this._applyUiSize();
      this._applyThumbnailSize();
    }

    if (QM.state.error) {
      this.errorNode.textContent = `Error: ${QM.state.error}`;
      this.errorNode.style.display = "";
    } else {
      this.errorNode.style.display = "none";
    }

    this._applyBagSearch();
    this._applyOutfitSearch();
    this._applySectionHeaders();
    this._applyRecentUpdateHeader();
    this._applyPendingSection();
    this.feedSelect.value = QM.state.appearanceFeedMode;
    this.underwearToggle.checked = QM.state.showUnderwear;
    this.armorToggle.checked = QM.state.showArmor;
    this.weaponsToggle.checked = QM.state.showWeapons;
    this.replaceRealAvatarToggle.checked = QM.state.replaceRealAvatarOnEquip;
    // A played Characters card's avatar can't be replaced, so the setting can't be
    // turned on there; one already on can still be turned off.
    const avatarLocked = QM.state.playerIsCharacter && !QM.state.replaceRealAvatarOnEquip;
    this.replaceRealAvatarToggle.disabled = avatarLocked;
    this.replaceRealAvatarToggle.title = QM.state.playerIsCharacter
      ? "This chat plays a character card. Only a persona's avatar can be replaced."
      : "";
    for (const [key, control] of Object.entries(this.hiddenSettingControls)) {
      if (control.type === "checkbox") control.checked = QM.state[key];
      else control.value = QM.state[key];
    }
    this.restoreInventoryButton.disabled = !QM.state.previousSnapshot;
    this.recentChangesContainer.replaceChildren(this._buildRecentChangesList());
    if (this.imageConnectionSelect && !this.imageConnectionSelect.disabled) {
      this.imageConnectionSelect.value = QM.state.imageConnectionId || "";
    }
    // Guarded against the active element: _paint() fires on every state
    // change, including ones unrelated to these fields (e.g. an equip action
    // elsewhere in the dock) -- an unconditional value= assignment here would
    // silently clobber an in-progress, not-yet-blurred edit. Falls back to
    // the real default TEXT (not just a placeholder ghost) when unset, so a
    // user edits FROM the actual default instead of writing a prompt from
    // scratch -- placeholder stays as a secondary safety net, never shown
    // once value is populated this way.
    if (document.activeElement !== this.itemPromptTextarea) {
      this.itemPromptTextarea.value = QM.state.itemImagePromptTemplate || QM_DEFAULT_ITEM_IMAGE_PROMPT_TEMPLATE;
    }
    if (document.activeElement !== this.outfitPromptTextarea) {
      this.outfitPromptTextarea.value =
        QM.state.outfitPortraitPromptTemplate || QM_DEFAULT_OUTFIT_PORTRAIT_PROMPT_TEMPLATE;
    }
    // display was previously only set once at _buildPortrait()'s construction
    // time, from whatever hasAvatar was at mount — harmless while the only
    // input was the persona's own avatar (rarely changes mid-session), but
    // outfit-portrait swapping changes this input constantly, so both the
    // src and the image/placeholder toggle need to be live here, not just src.
    const portraitUrl = QM.state.activeOutfitPortraitUrl() || QM.state.personaAvatarUrl;
    if (this.portraitImage && this.portraitPlaceholder) {
      this.portraitImage.style.display = portraitUrl ? "block" : "none";
      this.portraitPlaceholder.style.display = portraitUrl ? "none" : "flex";
      if (portraitUrl) QM.setImageSrc(this.portraitImage, portraitUrl);
      // Scales with Thumbnail Size same as item/outfit thumbnails, relative
      // to the 160x200 / 120x120 box _buildPortrait() sized at "M" — live
      // here (not just at _buildPortrait()'s one-time construction) since a
      // size change repaints without rebuilding the cached portrait nodes.
      const portraitScale = QM_PORTRAIT_SCALE[this.thumbnailSize];
      this.portraitImage.style.maxWidth = `${Math.round(160 * portraitScale)}px`;
      this.portraitImage.style.maxHeight = `${Math.round(200 * portraitScale)}px`;
      this.portraitPlaceholder.style.width = `${Math.round(120 * portraitScale)}px`;
      this.portraitPlaceholder.style.height = `${Math.round(120 * portraitScale)}px`;
      if (this.portraitFrame) {
        this.portraitFrame.style.clipPath = qmPortraitFrameClipPath(qmPortraitFrameCutSize(portraitScale));
      }
      if (this.portraitCorners) {
        const cornerSize = qmPortraitCornerSize(portraitScale);
        for (const corner of this.portraitCorners) {
          corner.style.width = `${cornerSize}px`;
          corner.style.height = `${cornerSize}px`;
        }
      }
    }
    this.equippedContainer.replaceChildren(this._buildEquippedSection());
    requestAnimationFrame(() => this._updateConnectorLines());
    this.outfitsContainer.replaceChildren(this._buildOutfitsList());
    this._applyBagTabs();
    this.listContainer.replaceChildren(this._buildItemList());
  },

  // Controls what QM.state.updateAppearanceFeedMode writes into this chat's
  // chatMeta.macroVariables (quartermaster_appearance_persona) every time
  // equip state changes — the value a {{getvar::...}} token in the
  // persona's own appearance field can pick up so Roleplay's Illustrator
  // image generation reflects what's actually equipped, without a user
  // having to hand-edit that field themselves.
  _buildAppearanceFeedRow() {
    const wrapper = document.createElement("div");
    Object.assign(wrapper.style, { fontSize: "12px" });

    const row = document.createElement("div");
    Object.assign(row.style, { display: "flex", alignItems: "center", gap: "6px" });

    const label = document.createElement("span");
    label.textContent = "Feed appearance:";
    label.style.color = "var(--muted-foreground, currentcolor)";

    const select = QM.smallInput("select");
    select.style.flex = "1";
    for (const option of QM_APPEARANCE_FEED_OPTIONS) {
      const optionEl = document.createElement("option");
      optionEl.value = option.value;
      optionEl.textContent = option.label;
      select.appendChild(optionEl);
    }
    select.addEventListener("change", () => QM.state.updateAppearanceFeedMode(select.value));
    this.feedSelect = select;

    const tooltip = this._buildInfoTooltip(
      "Writes the chosen text into a per-chat variable so a {{getvar::quartermaster_appearance_persona}} " +
        "token in the persona's own Appearance field resolves to it — letting image generation (e.g. " +
        "Illustrator) pick up what's actually equipped. Outfit portraits follow it too.\n\n" +
        QM_APPEARANCE_FEED_OPTIONS.map((option) => `${option.label}: ${option.help}`).join("\n") +
        "\n\nThe outfit options use the saved outfit that exactly matches what's equipped, and fall back " +
        "to the matching item option when none matches, it's hidden, or it has no text for that option. " +
        "Hidden items only count while worn.",
    );

    row.append(label, QM.hostControl(select, "Feed appearance"), tooltip);

    wrapper.append(row);
    return wrapper;
  },

  // Generate Image settings: which image_generation connection Quartermaster
  // itself uses (a purely local, per-chat preference -- never an Engine-wide
  // default, see server.mjs's own comment), and the two editable prompt
  // templates. The connection list is fetched client-side straight from the
  // Engine's own /api/connections (QM.listImageConnections, a plain fetch
  // with qmAuthHeaders) since no package permission gates what browser JS
  // can fetch same-origin.
  _buildImageGenerationSettingsRow() {
    const wrapper = document.createElement("div");
    Object.assign(wrapper.style, { fontSize: "12px", display: "flex", flexDirection: "column", gap: "8px" });

    const connectionRow = document.createElement("div");
    Object.assign(connectionRow.style, { display: "flex", alignItems: "center", gap: "6px" });
    const connectionLabel = document.createElement("span");
    connectionLabel.textContent = "Image connection:";
    connectionLabel.style.color = "var(--muted-foreground, currentcolor)";
    const connectionSelect = QM.smallInput("select");
    connectionSelect.style.flex = "1";
    connectionSelect.disabled = true;
    const defaultOption = document.createElement("option");
    defaultOption.value = "";
    defaultOption.textContent = "Loading connections…";
    connectionSelect.appendChild(defaultOption);
    connectionSelect.addEventListener("change", () => QM.state.updateImageConnectionId(connectionSelect.value));
    this.imageConnectionSelect = connectionSelect;
    connectionRow.append(connectionLabel, QM.hostControl(connectionSelect, "Image connection"));

    const connectionNote = document.createElement("p");
    Object.assign(connectionNote.style, {
      margin: "0",
      fontSize: "11px",
      color: "var(--muted-foreground, currentcolor)",
    });

    const populateConnections = () => {
      connectionSelect.disabled = true;
      const checkingOption = document.createElement("option");
      checkingOption.value = "";
      checkingOption.textContent = "Checking…";
      connectionSelect.replaceChildren(checkingOption);
      QM.listImageConnections().then(
        (connections) => {
          const useDefaultOption = document.createElement("option");
          useDefaultOption.value = "";
          useDefaultOption.textContent = "Use Engine default";
          const options = [
            useDefaultOption,
            ...connections.map((connection) => {
              const option = document.createElement("option");
              option.value = connection.id;
              option.textContent = connection.name || connection.id;
              return option;
            }),
          ];
          connectionSelect.replaceChildren(...options);
          connectionSelect.value = QM.state.imageConnectionId || "";
          connectionSelect.disabled = false;
          connectionNote.textContent =
            connections.length === 0
              ? "No image connection is configured in the Engine yet — Generate will be unavailable until one exists (Upload still works)."
              : "Used only for Quartermaster's own Generate image feature — never changes any Engine-wide default.";
        },
        () => {
          const errorOption = document.createElement("option");
          errorOption.value = "";
          errorOption.textContent = "Could not load connections";
          connectionSelect.replaceChildren(errorOption);
          const retry = document.createElement("button");
          retry.type = "button";
          retry.textContent = "↻ Retry";
          Object.assign(retry.style, {
            marginLeft: "6px",
            background: "none",
            border: "none",
            color: "var(--primary, currentcolor)",
            cursor: "pointer",
            font: "inherit",
            fontSize: "11px",
            padding: "0",
          });
          retry.addEventListener("click", populateConnections);
          connectionNote.replaceChildren(document.createTextNode("Could not check for an image connection."), retry);
        },
      );
    };
    populateConnections();

    const itemPromptLabel = document.createElement("p");
    itemPromptLabel.textContent = "Item image prompt template:";
    Object.assign(itemPromptLabel.style, { margin: "0", color: "var(--muted-foreground, currentcolor)" });
    const itemPromptTextarea = QM.smallInput("textarea");
    Object.assign(itemPromptTextarea.style, {
      width: "100%",
      minHeight: "48px",
      resize: "vertical",
      boxSizing: "border-box",
    });
    itemPromptTextarea.placeholder = QM_DEFAULT_ITEM_IMAGE_PROMPT_TEMPLATE;
    itemPromptTextarea.addEventListener("blur", () => QM.state.updateItemImagePromptTemplate(itemPromptTextarea.value));
    this.itemPromptTextarea = itemPromptTextarea;
    const itemPromptNote = document.createElement("p");
    itemPromptNote.textContent = "Tokens: {item}, {item_description}. Saves when you click away.";
    Object.assign(itemPromptNote.style, {
      margin: "0",
      fontSize: "11px",
      color: "var(--muted-foreground, currentcolor)",
    });

    const outfitPromptLabel = document.createElement("p");
    outfitPromptLabel.textContent = "Outfit portrait prompt template:";
    Object.assign(outfitPromptLabel.style, { margin: "0", color: "var(--muted-foreground, currentcolor)" });
    const outfitPromptTextarea = QM.smallInput("textarea");
    Object.assign(outfitPromptTextarea.style, {
      width: "100%",
      minHeight: "48px",
      resize: "vertical",
      boxSizing: "border-box",
    });
    outfitPromptTextarea.placeholder = QM_DEFAULT_OUTFIT_PORTRAIT_PROMPT_TEMPLATE;
    outfitPromptTextarea.addEventListener("blur", () =>
      QM.state.updateOutfitPortraitPromptTemplate(outfitPromptTextarea.value),
    );
    this.outfitPromptTextarea = outfitPromptTextarea;
    const outfitPromptNote = document.createElement("p");
    outfitPromptNote.textContent =
      "Tokens: {name}, {persona_appearance} (the persona's own Appearance field only), {equipped_items} " +
      "(the outfit's own description). Saves when you click away.";
    Object.assign(outfitPromptNote.style, {
      margin: "0",
      fontSize: "11px",
      color: "var(--muted-foreground, currentcolor)",
    });

    wrapper.append(
      connectionRow,
      connectionNote,
      itemPromptLabel,
      itemPromptTextarea,
      itemPromptNote,
      outfitPromptLabel,
      outfitPromptTextarea,
      outfitPromptNote,
    );
    return wrapper;
  },

  // Fixed-size (outside the zoom wrapper) so the size control itself
  // doesn't grow/shrink along with everything it controls. The active size
  // gets QM.button's primary fill; the other two stay neutral outlines —
  // reapplied by _applyUiSize rather than baked in here, so a size change
  // can update the same buttons in place without rebuilding them.
  _buildUiSizeRow() {
    const row = document.createElement("div");
    Object.assign(row.style, {
      display: "flex",
      alignItems: "center",
      gap: "4px",
      fontSize: "11px",
      flexShrink: "0",
    });

    const label = document.createElement("span");
    label.textContent = "UI size:";
    label.style.color = "var(--muted-foreground, currentcolor)";
    row.appendChild(label);

    this.uiSizeButtons = {};
    for (const size of Object.keys(QM_UI_SIZES)) {
      const button = QM.button(size);
      Object.assign(button.style, { padding: "1px 8px", fontSize: "11px" });
      button.addEventListener("click", () => this._setUiSize(size));
      this.uiSizeButtons[size] = button;
      row.appendChild(button);
    }
    return row;
  },

  _setUiSize(size) {
    if (!QM_UI_SIZES[size] || this.uiSize === size) return;
    this.uiSize = size;
    qmWriteUiSize(size);
    this._applyUiSize();
    // The zoom factor changed, which shifts the outfits/equipped/bag
    // columns' own stack threshold (_applyResponsiveLayout reads it) even
    // though the real body width didn't move.
    this._applyResponsiveLayout();
  },

  _applyUiSize() {
    if (this.zoomWrapper) this.zoomWrapper.style.zoom = this._zoomFactor();
    for (const [size, button] of Object.entries(this.uiSizeButtons || {})) {
      const active = size === this.uiSize;
      button.style.background = active ? "var(--primary, #444)" : "var(--secondary, transparent)";
      button.style.color = active ? "var(--primary-foreground, #fff)" : "var(--secondary-foreground, inherit)";
      button.style.border = active ? "none" : "1px solid var(--border, rgba(0,0,0,0.2))";
    }
  },

  // Controls the pixel box size of outfit portrait thumbnails and item
  // placeholder images — separate from UI Size (that's a CSS zoom over the
  // whole dock; this only affects how much room images take up in each
  // card). Outfit/item cards already get rebuilt on every repaint, so a
  // size change just triggers a full repaint rather than a live style patch.
  _buildThumbnailSizeRow() {
    const row = document.createElement("div");
    Object.assign(row.style, {
      display: "flex",
      alignItems: "center",
      gap: "4px",
      fontSize: "11px",
      flexShrink: "0",
    });

    const label = document.createElement("span");
    label.textContent = "Thumbnail size:";
    label.style.color = "var(--muted-foreground, currentcolor)";
    row.appendChild(label);

    this.thumbnailSizeButtons = {};
    for (const size of Object.keys(QM_THUMBNAIL_SIZES)) {
      const button = QM.button(size);
      Object.assign(button.style, { padding: "1px 8px", fontSize: "11px" });
      button.addEventListener("click", () => this._setThumbnailSize(size));
      this.thumbnailSizeButtons[size] = button;
      row.appendChild(button);
    }
    return row;
  },

  _setThumbnailSize(size) {
    if (!QM_THUMBNAIL_SIZES[size] || this.thumbnailSize === size) return;
    this.thumbnailSize = size;
    qmWriteThumbnailSize(size);
    this._applyThumbnailSize();
    this._paint();
  },

  _applyThumbnailSize() {
    for (const [size, button] of Object.entries(this.thumbnailSizeButtons || {})) {
      const active = size === this.thumbnailSize;
      button.style.background = active ? "var(--primary, #444)" : "var(--secondary, transparent)";
      button.style.color = active ? "var(--primary-foreground, #fff)" : "var(--secondary-foreground, inherit)";
      button.style.border = active ? "none" : "1px solid var(--border, rgba(0,0,0,0.2))";
    }
  },

  // A small "?" badge revealing `text` in a positioned popover — on hover
  // (desktop, pure CSS via .qm-tooltip-wrap:hover in QM_DOCK_STYLE) AND on
  // click/tap (qmTogglePopover's .qm-tooltip-open class), since :hover
  // alone is unreachable on a touchscreen and this dock commits to mobile
  // support. Replaces the permanent explanatory paragraphs Settings used to
  // carry under every control — shown on demand instead of always taking
  // vertical space.
  _buildInfoTooltip(text) {
    const wrapper = document.createElement("span");
    wrapper.className = "qm-tooltip-wrap";

    const badge = document.createElement("button");
    badge.type = "button";
    badge.textContent = "?";
    badge.setAttribute("aria-label", "More info");
    Object.assign(badge.style, {
      width: "14px",
      height: "14px",
      borderRadius: "50%",
      border: "1px solid var(--border, rgba(128,128,128,0.4))",
      background: "var(--secondary, transparent)",
      color: "var(--muted-foreground, inherit)",
      fontSize: "10px",
      lineHeight: "12px",
      padding: "0",
      cursor: "pointer",
      flexShrink: "0",
    });
    const popover = document.createElement("div");
    popover.className = "qm-tooltip-popover";
    popover.textContent = text;
    Object.assign(popover.style, {
      whiteSpace: "pre-line",
      position: "absolute",
      top: "18px",
      left: "0",
      zIndex: "30",
      // Wide enough that the Feed Appearance tooltip's own
      // {{getvar::quartermaster_appearance_persona}} token (the longest
      // unbroken run any tooltip currently has) reads on one line instead
      // of an awkward mid-token break — 220px forced it to wrap there.
      width: "320px",
      boxSizing: "border-box",
      padding: "8px",
      borderRadius: "var(--radius, 4px)",
      border: "1px solid var(--border, rgba(128,128,128,0.4))",
      background: "var(--popover, var(--card, #1a1a1a))",
      color: "var(--popover-foreground, inherit)",
      fontSize: "11px",
      lineHeight: "1.4",
      boxShadow: "0 4px 12px rgba(0,0,0,0.25)",
      // A long unbroken token (the {{getvar::...}} macro name in the Feed
      // Appearance tooltip has no spaces to wrap at) would otherwise overflow
      // this fixed width instead of breaking mid-token to stay inside it.
      overflowWrap: "break-word",
      wordBreak: "break-word",
    });

    // Defaults it may get flipped away from -- see qmClampPopoverToContainer.
    // Re-clamped on every open (click OR hover), since #qm-dock-body's own
    // overflow:auto clips a stray edge otherwise, regardless of growth
    // direction.
    const tooltipDefaults = { left: "0", right: "auto", top: "18px", bottom: "auto" };
    const clampToDock = () => qmClampPopoverToContainer(popover, this.body, tooltipDefaults);
    wrapper.addEventListener("mouseenter", () => requestAnimationFrame(clampToDock));
    badge.addEventListener("click", (event) => qmTogglePopover(wrapper, "qm-tooltip-open", event, clampToDock));
    qmBindPopoverDocumentListener();

    wrapper.append(badge, popover);
    return wrapper;
  },

  // A "⋯" button opening a small dropdown of secondary actions — used by
  // both item and outfit cards to collapse Edit/Update/Delete out of the
  // name row, so Equip can live there instead and the description gets the
  // width that used to go to a fixed action column. Click-only (no hover
  // reveal, unlike the info tooltip) since this holds real actions,
  // including a destructive one -- hovering shouldn't be enough to expose
  // them. Each action's own onClick is responsible for any confirmation it
  // needs (Delete already confirms through _confirmDelete).
  _buildCardOverflowMenu(actions) {
    const wrapper = document.createElement("span");
    wrapper.className = "qm-overflow-wrap";

    const button = QM.button("⋯", { border: true, bg: "transparent", fg: "inherit" });
    Object.assign(button.style, { width: "32px", padding: "2px 0", flexShrink: "0" });

    const menu = document.createElement("div");
    menu.className = "qm-overflow-menu";
    Object.assign(menu.style, {
      position: "absolute",
      top: "100%",
      right: "0",
      zIndex: "30",
      marginTop: "2px",
      flexDirection: "column",
      minWidth: "110px",
      borderRadius: "var(--radius, 4px)",
      border: "1px solid var(--border, rgba(128,128,128,0.4))",
      background: "var(--popover, var(--card, #1a1a1a))",
      boxShadow: "0 4px 12px rgba(0,0,0,0.25)",
      overflow: "hidden",
    });

    // Defaults it may get flipped away from -- see qmClampPopoverToContainer.
    // Right-aligned by default (grows leftward from the button, since the
    // button itself usually sits near a card's right edge); re-clamped on
    // every open since #qm-dock-body's own overflow:auto otherwise clips
    // whichever edge this would cross, most often the bottom for a card
    // near the end of a scrolled list.
    const menuDefaults = { left: "auto", right: "0", top: "100%", bottom: "auto" };
    button.addEventListener("click", (event) =>
      qmTogglePopover(wrapper, "qm-overflow-open", event, () =>
        qmClampPopoverToContainer(menu, this.body, menuDefaults),
      ),
    );

    for (const action of actions) {
      const menuItem = document.createElement("button");
      menuItem.type = "button";
      menuItem.textContent = action.label;
      Object.assign(menuItem.style, {
        display: "block",
        width: "100%",
        padding: "6px 10px",
        textAlign: "left",
        background: "transparent",
        border: "none",
        color: action.danger ? QM_COLOR_DANGER : "inherit",
        cursor: "pointer",
        font: "inherit",
        fontSize: "11px",
      });
      menuItem.addEventListener("click", (event) => {
        event.stopPropagation();
        qmClosePopover();
        action.onClick();
      });
      menu.appendChild(menuItem);
    }

    wrapper.append(button, menu);
    return wrapper;
  },

  // Small caps-label divider used to break Settings' controls into named
  // groups — Appearance/Hidden Items/Display/Image Generation/Data — instead of one flat
  // run of unrelated rows.
  _buildSettingsGroupHeader(label) {
    const wrapper = document.createElement("div");
    Object.assign(wrapper.style, { marginTop: "12px", marginBottom: "6px" });
    const text = document.createElement("div");
    text.textContent = label;
    Object.assign(text.style, {
      fontWeight: "600",
      fontSize: "11px",
      textTransform: "uppercase",
      letterSpacing: "0.04em",
      color: "var(--muted-foreground, inherit)",
      marginBottom: "6px",
    });
    const rule = document.createElement("div");
    rule.style.borderTop = "1px solid var(--border, rgba(128,128,128,0.3))";
    wrapper.append(text, rule);
    return wrapper;
  },

  // The Settings tab's content — grouped, not a flat list of nine unrelated
  // rows. No accordion/chevron of its own any more: which top-level view
  // (Inventory vs Settings) is showing is what controls visibility now, see
  // _paint()'s own top-level tab switch.
  _buildSettingsSection() {
    const section = document.createElement("div");
    section.append(
      this._buildSettingsGroupHeader("Appearance"),
      this._buildAppearanceFeedRow(),
      this._buildRealAvatarToggleRow(),
      this._buildSettingsGroupHeader("Hidden items"),
      ...this._buildHiddenItemSettingsRows(),
      this._buildSettingsGroupHeader("Display"),
      this._buildSlotVisibilityRow(),
      this._buildQuickDeleteRow(),
      this._buildSettingsGroupHeader("Image generation"),
      this._buildImageGenerationSettingsRow(),
      this._buildRefreshImagesRow(),
      this._buildMissingImagesRow(),
      this._buildSettingsGroupHeader("Data"),
      this._buildExportImportRow(),
      this._buildResetInventoryRow(),
    );
    return section;
  },

  // Portable character sheet: export the current chat's items/outfits/
  // settings as a downloadable file, or replace them by importing one back —
  // in a fresh chat this needs no tracker agent enabled at all, matching the
  // original extension's own export/import.
  _buildExportImportRow() {
    const row = document.createElement("div");
    Object.assign(row.style, { display: "flex", alignItems: "center", gap: "10px" });

    const exportButton = QM.button("Export…", {
      bg: "var(--secondary, transparent)",
      fg: "var(--secondary-foreground, inherit)",
      border: true,
    });
    exportButton.addEventListener("click", async () => {
      exportButton.disabled = true;
      try {
        const payload = await QM.state.exportInventory();
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        const personaSlug = qmFilenameSafe(payload.personaName);
        const datePart = new Date().toISOString().slice(0, 10);
        link.download = `quartermaster-inventory-${personaSlug ? `${personaSlug}-` : ""}${datePart}.json`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 0);
      } catch (error) {
        QM.state.error = error instanceof Error ? error.message : String(error);
        QM.state._notify();
      } finally {
        exportButton.disabled = false;
      }
    });

    const importButton = QM.button("Import…", {
      bg: "var(--secondary, transparent)",
      fg: "var(--secondary-foreground, inherit)",
      border: true,
    });
    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = "application/json";
    fileInput.style.display = "none";
    fileInput.addEventListener("change", async () => {
      const file = fileInput.files && fileInput.files[0];
      fileInput.value = "";
      if (!file) return;
      const hasExistingData = (QM.state.items ?? []).length > 0 || (QM.state.outfits ?? []).length > 0;
      const message = "Importing replaces this chat's current items and outfits. Continue?";
      if (hasExistingData && !(await hostConfirm({ message }))) return;
      let payload;
      try {
        payload = JSON.parse(await file.text());
      } catch {
        QM.state.error = "That file isn't valid JSON.";
        QM.state._notify();
        return;
      }
      await QM.state.importInventory(payload);
    });
    importButton.addEventListener("click", () => fileInput.click());

    row.append(exportButton, importButton, fileInput);
    return row;
  },

  // Manual escape hatch for QM._missingItemImageIds (00-api.js): once an
  // item's image request 404s, every equip-slot box and bag row remembers
  // that for the rest of the session rather than re-requesting (and
  // re-404ing) it on every repaint. That's the right default, but it means
  // a pack image dropped straight into the gallery folder mid-session, or a
  // just-uploaded image that should now show everywhere it's cached as
  // missing, doesn't appear until something clears that cache. Reopening the
  // dock only retries images that failed for another reason (see
  // QM.retryFailedImages); this clears everything, including the loaded-image
  // cache QM.setImageSrc keeps when an Admin Secret is saved.
  _buildRefreshImagesRow() {
    const row = document.createElement("div");
    Object.assign(row.style, { display: "flex", alignItems: "center", gap: "10px" });

    const description = document.createElement("span");
    description.textContent = "Re-check every item for a matching image.";
    Object.assign(description.style, { fontSize: "11px", color: "var(--muted-foreground, inherit)", flex: "1" });

    const refreshButton = QM.button("Refresh images", {
      bg: "var(--secondary, transparent)",
      fg: "var(--secondary-foreground, inherit)",
      border: true,
    });
    refreshButton.addEventListener("click", () => {
      QM._missingItemImageIds.clear();
      QM.clearImageCache();
      this._resetCachedNodes();
      this._paint();
    });

    row.append(description, refreshButton);
    return row;
  },

  // The safety net for a bad tracker-agent turn: server.mjs's
  // reconcileTrackerOutput snapshots items+outfits right before applying
  // each turn's changes, so this can revert to exactly how things stood
  // before the LAST agent update, even if that turn wiped or badly mangled
  // the inventory and there's no export file to re-import. Single-level —
  // restoring consumes the snapshot, so the button disables itself again
  // right after (synced every _paint from QM.state.previousSnapshot, same
  // as the other Settings toggles) until the next agent turn creates a new
  // one.
  _buildRestoreInventoryRow() {
    const row = document.createElement("div");
    Object.assign(row.style, { display: "flex", alignItems: "center", gap: "10px" });

    const description = document.createElement("span");
    description.textContent = "Revert to the state from just before the last agent update, kit import or reset.";
    Object.assign(description.style, { fontSize: "11px", color: "var(--muted-foreground, inherit)", flex: "1" });

    const restoreButton = QM.button("Restore inventory", {
      bg: "var(--secondary, transparent)",
      fg: "var(--secondary-foreground, inherit)",
      border: true,
    });
    restoreButton.disabled = !QM.state.previousSnapshot;
    restoreButton.addEventListener("click", async () => {
      const message =
        "Replace the current items and outfits with the state from before the last agent update, kit import or reset?";
      if (!(await hostConfirm({ message }))) return;
      restoreButton.disabled = true;
      await QM.state.restoreInventory();
    });
    this.restoreInventoryButton = restoreButton;

    row.append(description, restoreButton);
    return row;
  },

  // Agent changes to hidden items waiting on the user (13-pending.js's
  // qmBuildPendingEntry cards) -- above Recent Item Updates, and only there
  // at all while something is waiting. Always expanded: each needs a choice.
  _buildPendingSection() {
    const section = document.createElement("div");
    Object.assign(section.style, {
      border: `1px solid ${QM_COLOR_WARNING}`,
      borderRadius: "var(--radius, 4px)",
      marginBottom: "8px",
      padding: "6px 8px 8px",
      flexDirection: "column",
      gap: "6px",
    });
    const label = document.createElement("span");
    Object.assign(label.style, {
      fontWeight: "600",
      fontSize: "11px",
      textTransform: "uppercase",
      letterSpacing: "0.04em",
      color: QM_COLOR_WARNING,
    });
    const list = document.createElement("div");
    Object.assign(list.style, { display: "flex", flexDirection: "column", gap: "6px" });
    section.append(label, list);
    this.pendingSection = section;
    this.pendingList = list;
    this._pendingLabel = label;
    return section;
  },

  _applyPendingSection() {
    const entries = QM.state.pendingHiddenChanges ?? [];
    this.pendingSection.style.display = entries.length > 0 ? "flex" : "none";
    this._pendingLabel.textContent = `Pending item changes (${entries.length})`;
    this.pendingList.replaceChildren(...entries.map((entry) => qmBuildPendingEntry(entry)));
  },

  // The collapsible accordion that replaced Settings in this same visual
  // slot (see _paint()'s top-level view split) — everything about reviewing
  // and recovering from what the tracker agent just did, in one place:
  // Restore Inventory (whole-state) above the per-item Recent Item Updates
  // list. Collapsed by default; the header itself always shows a compact
  // +N/↑N/−N count (see _applyRecentUpdateHeader) so there's something to
  // glance at without expanding.
  _buildRecentUpdateSection() {
    const section = document.createElement("div");
    Object.assign(section.style, {
      border: "1px solid var(--border, rgba(128,128,128,0.3))",
      borderRadius: "var(--radius, 4px)",
      marginBottom: "8px",
      overflow: "hidden",
    });

    const header = document.createElement("button");
    header.type = "button";
    Object.assign(header.style, {
      display: "flex",
      alignItems: "center",
      gap: "6px",
      width: "100%",
      padding: "6px 8px",
      background: "var(--secondary, transparent)",
      color: "inherit",
      border: "none",
      font: "inherit",
      textAlign: "left",
      cursor: "pointer",
    });

    const chevron = document.createElement("span");
    chevron.textContent = "▸";
    Object.assign(chevron.style, {
      display: "inline-block",
      transition: "transform 0.15s ease",
      transform: this.recentUpdateExpanded ? "rotate(90deg)" : "rotate(0deg)",
    });
    this.recentUpdateChevron = chevron;

    const label = document.createElement("span");
    label.textContent = "Recent item updates";
    Object.assign(label.style, {
      fontWeight: "600",
      fontSize: "11px",
      textTransform: "uppercase",
      letterSpacing: "0.04em",
    });

    const countBadge = document.createElement("span");
    Object.assign(countBadge.style, {
      fontSize: "11px",
      fontWeight: "600",
      marginLeft: "auto",
      display: "flex",
      gap: "8px",
    });
    this.recentUpdateCountBadge = countBadge;

    header.append(chevron, label, countBadge);
    header.addEventListener("click", () => {
      this.recentUpdateExpanded = !this.recentUpdateExpanded;
      content.style.display = this.recentUpdateExpanded ? "flex" : "none";
      this.recentUpdateChevron.style.transform = this.recentUpdateExpanded ? "rotate(90deg)" : "rotate(0deg)";
    });

    // Plain display:none/"" toggle, not a max-height+overflow:hidden
    // transition (what the old Settings accordion used, and what this
    // section itself tried first) — that approach went through two rounds
    // of real leaks here (padding not folded into the 0px, then a flex
    // container's own min-height:"auto" default overriding max-height
    // per spec) before landing on this instead: display:none removes the
    // element from layout entirely, so there's no box-model subtlety left
    // to get wrong. The tradeoff is losing the slide animation the old
    // accordion had; correctness here matters more than that polish.
    const content = document.createElement("div");
    Object.assign(content.style, {
      padding: "8px",
      display: this.recentUpdateExpanded ? "flex" : "none",
      flexDirection: "column",
      gap: "8px",
    });

    const container = document.createElement("div");
    this.recentChangesContainer = container;
    content.append(this._buildRestoreInventoryRow(), container);

    section.append(header, content);
    return section;
  },

  // One row per touched item (never per field) — Revert resets everything
  // about that item atomically, matching how the server records it. Diff
  // text is computed here from the raw before/after values the server
  // persisted, so a row only mentions fields that actually changed
  // ("qty 2→1 · moved to Bag") instead of restating every field regardless.
  // Reasoning is shown whether or not anything changed -- a quiet turn is
  // still worth reading the agent's own reasoning for.
  _buildRecentChangesList() {
    const change = QM.state.lastTrackerChange;
    const list = document.createElement("div");
    Object.assign(list.style, { display: "flex", flexDirection: "column", gap: "4px" });

    const hasAnyChange =
      change && (change.addedItems.length > 0 || change.updatedItems.length > 0 || change.removedItems.length > 0);
    if (!hasAnyChange) {
      const empty = QM.textNode(change ? "Nothing changed on the last automatic update." : "No automatic updates yet.");
      Object.assign(empty.style, { fontSize: "11px", color: "var(--muted-foreground, inherit)" });
      list.appendChild(empty);
      if (!change || !change.reasoning) return list;
    } else {
      // Revert sits to the LEFT of the item text -- right beside what it
      // applies to, not trailing off on the far side of the row.
      const buildRow = (symbol, color, label, name, detail, itemId) => {
        const row = document.createElement("div");
        Object.assign(row.style, { display: "flex", alignItems: "center", gap: "8px", fontSize: "11px" });

        if (itemId) {
          const revertButton = QM.button("Revert", {
            bg: "var(--secondary, transparent)",
            fg: "var(--secondary-foreground, inherit)",
            border: true,
          });
          Object.assign(revertButton.style, { padding: "2px 8px", fontSize: "10px", flexShrink: "0" });
          revertButton.addEventListener("click", async () => {
            revertButton.disabled = true;
            await QM.state.revertTrackerItem(itemId);
          });
          row.appendChild(revertButton);
        }

        const text = document.createElement("span");
        text.style.flex = "1";
        text.style.color = color;
        text.textContent = `${symbol} ${label}  ${name}${detail ? `  ${detail}` : ""}`;
        row.appendChild(text);
        return row;
      };

      const fieldDiffText = (before, after) => {
        const parts = [];
        if (before.quantity !== after.quantity) parts.push(`qty ${before.quantity}→${after.quantity}`);
        if (before.location !== after.location) parts.push(`moved to ${qmLocationLabel(after.location)}`);
        if (before.description !== after.description) parts.push("description changed");
        return parts.join(" · ");
      };

      for (const entry of change.addedItems) {
        list.appendChild(buildRow("+", QM_COLOR_SUCCESS, "Added", entry.name, "", entry.id));
      }
      for (const entry of change.updatedItems) {
        list.appendChild(
          buildRow("↑", QM_COLOR_WARNING, "Updated", entry.name, fieldDiffText(entry.before, entry.after), entry.id),
        );
      }
      for (const entry of change.removedItems) {
        list.appendChild(buildRow("−", QM_COLOR_DANGER, "Removed", entry.name, "", entry.id));
      }
      if (change.equippedOutfitName) {
        list.appendChild(buildRow("⚙", "inherit", "Equipped outfit:", change.equippedOutfitName, "", null));
      }
    }

    if (change && change.reasoning) {
      const reasoning = document.createElement("div");
      reasoning.textContent = `Reasoning: "${change.reasoning}"`;
      Object.assign(reasoning.style, {
        fontSize: "11px",
        fontStyle: "italic",
        color: "var(--muted-foreground, inherit)",
        marginTop: "4px",
      });
      list.appendChild(reasoning);
    }
    return list;
  },

  // Keeps the accordion header's collapsed-state count readout
  // (+N / ↑N / −N, same symbols and colors the expanded rows use) in sync
  // every paint — a glanceable summary of what changed without expanding.
  // A segment is omitted entirely when its count is 0, so a quiet turn
  // shows nothing extra in the header at all.
  _applyRecentUpdateHeader() {
    const change = QM.state.lastTrackerChange;
    const counts = [
      { count: change ? change.addedItems.length : 0, symbol: "+", color: QM_COLOR_SUCCESS },
      { count: change ? change.updatedItems.length : 0, symbol: "↑", color: QM_COLOR_WARNING },
      { count: change ? change.removedItems.length : 0, symbol: "−", color: QM_COLOR_DANGER },
    ];
    this.recentUpdateCountBadge.replaceChildren(
      ...counts
        .filter((entry) => entry.count > 0)
        .map((entry) => {
          const span = document.createElement("span");
          span.textContent = `${entry.symbol}${entry.count}`;
          span.style.color = entry.color;
          return span;
        }),
    );
  },

  // A single row, one checkbox per group: "Show Slots: [ ] Underwear
  // [ ] Armor [ ] Weapons". Matches the original extension's SLOT_GROUPS
  // convention — armor, underwear, and weapon are the only groups with a
  // toggle, everything else is always on. A group hidden here removes its
  // slots from both the portrait ring and the equip picker (07-ui.js's
  // defaultSlotSelect), not just a cosmetic hide — see
  // QM.state.groupVisible/slotVisible.
  _buildSlotVisibilityRow() {
    const row = document.createElement("div");
    Object.assign(row.style, {
      display: "flex",
      flexWrap: "wrap",
      alignItems: "center",
      gap: "10px",
      fontSize: "12px",
    });

    const label = document.createElement("span");
    label.textContent = "Show slots:";
    label.style.color = "var(--muted-foreground, currentcolor)";
    row.appendChild(label);

    const build = (labelText, onChange) => {
      const checkboxLabel = document.createElement("label");
      Object.assign(checkboxLabel.style, { display: "flex", alignItems: "center", gap: "4px", cursor: "pointer" });
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.addEventListener("change", () => onChange(checkbox.checked));
      const text = document.createElement("span");
      text.textContent = labelText;
      checkboxLabel.append(QM.hostControl(checkbox), text);
      return { label: checkboxLabel, checkbox };
    };

    const underwear = build("Underwear", (value) => QM.state.updateShowUnderwear(value));
    this.underwearToggle = underwear.checkbox;
    const armor = build("Armor", (value) => QM.state.updateShowArmor(value));
    this.armorToggle = armor.checkbox;
    const weapons = build("Weapons", (value) => QM.state.updateShowWeapons(value));
    this.weaponsToggle = weapons.checkbox;

    row.append(
      underwear.label,
      armor.label,
      weapons.label,
      this._buildInfoTooltip(
        "Unticked groups drop out of the portrait ring and the slot pickers. Items stay in your Bag.",
      ),
    );
    return row;
  },

  // Opt-in, default-off: also push the active outfit's portrait to the
  // persona's REAL avatar (not just this dock's own display), reverting to
  // whatever it was before when unequipped. Two costs worth surfacing right
  // here rather than only in the README, since this toggle is the one place
  // a user decides to take them on: (1) the Engine keeps a permanent version
  // history entry on every avatar change — no way to suppress it; (2) other
  // Marinara UI showing the persona's avatar (chat header, persona picker)
  // may take a while to visually catch up, per a known Engine-side caching
  // behavior — generation-time reads (e.g. "send avatar as reference") are
  // unaffected, this dock's own portrait display is unaffected either way.
  _buildRealAvatarToggleRow() {
    const { row, checkbox } = this._buildSettingsCheckboxRow(
      "Replace persona's real avatar on equip",
      "Reverts automatically when unequipped. Each change adds a permanent entry to the persona's " +
        "version history (can't be turned off), and other Marinara screens showing this avatar may take " +
        "a bit to catch up visually — image generation itself isn't affected.",
      (checked) => QM.state.updateReplaceRealAvatarOnEquip(checked),
    );
    this.replaceRealAvatarToggle = checkbox;
    return row;
  },

  // [ ] label [?] -- one Settings checkbox with its help popover.
  _buildSettingsCheckboxRow(labelText, help, onChange) {
    const row = document.createElement("div");
    Object.assign(row.style, { display: "flex", alignItems: "center", gap: "6px", fontSize: "12px" });

    const checkboxLabel = document.createElement("label");
    Object.assign(checkboxLabel.style, { display: "flex", alignItems: "center", gap: "4px", cursor: "pointer" });
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.addEventListener("change", () => onChange(checkbox.checked));
    const text = document.createElement("span");
    text.textContent = labelText;
    checkboxLabel.append(QM.hostControl(checkbox), text);

    row.append(checkboxLabel, this._buildInfoTooltip(help));
    return { row, checkbox };
  },

  // Settings → Hidden Items. All four are per chat and synced every _paint
  // from QM.state via this.hiddenSettingControls (keyed by setting name).
  _buildHiddenItemSettingsRows() {
    const controls = {};
    const toggle = (key, labelText, help) => {
      const { row, checkbox } = this._buildSettingsCheckboxRow(labelText, help, (checked) =>
        QM.state.updateHiddenSetting(key, checked),
      );
      controls[key] = checkbox;
      return row;
    };

    const accessRow = document.createElement("div");
    Object.assign(accessRow.style, { display: "flex", alignItems: "center", gap: "6px", fontSize: "12px" });
    const accessLabel = document.createElement("span");
    accessLabel.textContent = "Hidden item access:";
    accessLabel.style.color = "var(--muted-foreground, currentcolor)";
    const accessSelect = QM.smallInput("select");
    accessSelect.style.flex = "1";
    accessSelect.style.minWidth = "0";
    for (const option of QM_HIDDEN_ITEM_ACCESS_OPTIONS) {
      const optionEl = document.createElement("option");
      optionEl.value = option.value;
      optionEl.textContent = option.label;
      accessSelect.appendChild(optionEl);
    }
    accessSelect.addEventListener("change", () => QM.state.updateHiddenSetting("hiddenItemAccess", accessSelect.value));
    controls.hiddenItemAccess = accessSelect;
    accessRow.append(
      accessLabel,
      QM.hostControl(accessSelect, "Hidden item access"),
      this._buildInfoTooltip(
        "What the agent may do to a hidden item while Ask before is off (while it's on, every change " +
          "waits for you and this only presets its Show box):\n\n" +
          QM_HIDDEN_ITEM_ACCESS_OPTIONS.map((option) => `${option.label}: ${option.help}`).join("\n\n") +
          "\n\nThe agent never changes a locked description, whichever you pick.",
      ),
    );

    const rows = [
      toggle(
        "askBeforeHiddenChanges",
        "Ask before agent changes to hidden items",
        "On: every agent change to a hidden item waits for you under Pending item changes, showing what " +
          "would change. Off: Hidden item access decides, and a notice says what happened.",
      ),
      accessRow,
      toggle(
        "wardrobeUsesHidden",
        "Build wardrobe can use hidden items",
        "Off: Build wardrobe never sees hidden items. On: it may use them, and you choose per item what " +
          "happens before anything is saved. A new piece named like a hidden item always asks first.",
      ),
      toggle(
        "hiddenOnlyInHiddenTab",
        "Hidden items only in the Hidden tab",
        "On: hidden items list only under the Bag's Hidden tab. Off: they also show in their usual tab, " +
          "marked Hidden.",
      ),
    ];
    this.hiddenSettingControls = controls;
    return rows;
  },

  // Per device (localStorage), unlike the per-chat settings around it.
  _buildQuickDeleteRow() {
    const { row, checkbox } = this._buildSettingsCheckboxRow(
      "Quick delete (this device only)",
      "Adds a Delete button straight on item and outfit cards, instead of only in the ⋯ menu. It still " +
        "asks before deleting. Saved in this browser, so it applies to every chat here.",
      (checked) => {
        this.quickDelete = checked;
        qmWriteQuickDelete(checked);
        this._paint();
      },
    );
    checkbox.checked = this.quickDelete;
    return row;
  },

  // Built once (like the forms) and cached on this.portraitImage/
  // this.portraitPlaceholder so a refreshed avatar can be applied live
  // without a repaint — see render()'s own comment on why both need their
  // display toggled on every render now, not just src. Shows the active
  // outfit's own portrait when one's set (QM.state.activeOutfitPortraitUrl),
  // falling back to the persona's real avatar otherwise.
  _buildPortrait() {
    const wrapper = document.createElement("div");
    Object.assign(wrapper.style, {
      display: "flex",
      justifyContent: "center",
      marginBottom: "8px",
      position: "relative",
      // middleRow's alignItems: "stretch" (see _buildEquippedSection's own
      // comment) stretches every flex item to match whichever sibling is
      // tallest — originally always the portrait, since its own max height
      // (200 * portraitScale) comfortably exceeded the slot columns' stacked
      // height. At smaller Thumbnail Sizes that's flipped: 5 stacked slot
      // boxes can now be taller than a shrunk portrait, so stretch was
      // pulling the frame down to match THEM instead, leaving empty border
      // below the actual photo. align-self: center opts this one item out
      // of that stretch, sizing it to its own content (the image/
      // placeholder) regardless of which side is taller, while still
      // centering it vertically alongside whichever side is.
      alignSelf: "center",
    });

    // QM_PORTRAIT_SCALE, not QM_THUMBNAIL_SIZES directly — the portrait
    // needs to scale much more aggressively per size than item/outfit
    // thumbnails do, since 5 slot-box pairs need real vertical room beside
    // it not to overlap at S/M. See QM_PORTRAIT_SCALE's own comment.
    const portraitScale = QM_PORTRAIT_SCALE[this.thumbnailSize];

    // No fixed box — the frame just centers whatever's inside it. A fixed
    // square with object-fit: cover was cropping non-square avatars; capping
    // width/height on the <img> itself and letting it size naturally (below)
    // shows the whole portrait at its real aspect ratio instead. The frame
    // itself (not the image/placeholder) carries QM_PORTRAIT_FRAME_STYLE now
    // — see that constant's own comment for why.
    const frame = document.createElement("div");
    Object.assign(frame.style, {
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      clipPath: qmPortraitFrameClipPath(qmPortraitFrameCutSize(portraitScale)),
      ...QM_PORTRAIT_FRAME_STYLE,
    });
    // Measured by _updateConnectorLines to find where the connector lines
    // should actually terminate — the frame is the real visual boundary
    // (border, clip-path corners), not `wrapper`, which also contains the
    // corner ornaments sitting outside that boundary.
    this.portraitFrame = frame;

    const image = document.createElement("img");
    image.alt = "Persona portrait";
    const hasAvatar = Boolean(QM.state.personaAvatarUrl);
    Object.assign(image.style, {
      maxWidth: `${Math.round(160 * portraitScale)}px`,
      maxHeight: `${Math.round(200 * portraitScale)}px`,
      width: "auto",
      height: "auto",
      objectFit: "contain",
      display: hasAvatar ? "block" : "none",
    });
    if (hasAvatar) image.src = QM.state.personaAvatarUrl;
    this.portraitImage = image;

    const placeholder = document.createElement("span");
    placeholder.textContent = "No portrait";
    Object.assign(placeholder.style, {
      width: `${Math.round(120 * portraitScale)}px`,
      height: `${Math.round(120 * portraitScale)}px`,
      background: "var(--muted, rgba(128,128,128,0.15))",
      display: hasAvatar ? "none" : "flex",
      alignItems: "center",
      justifyContent: "center",
      fontSize: "11px",
      color: "var(--muted-foreground, currentcolor)",
    });
    image.addEventListener("error", () => {
      image.style.display = "none";
      placeholder.style.display = "flex";
      requestAnimationFrame(() => this._updateConnectorLines());
    });
    image.addEventListener("load", () => {
      image.style.display = "block";
      placeholder.style.display = "none";
      // The one geometry change that doesn't go through a full
      // _buildEquippedSection() rebuild — a freshly loaded avatar can change
      // the frame's rendered size (different aspect ratio than whatever was
      // showing before), so the connector lines need their own explicit
      // recompute here.
      requestAnimationFrame(() => this._updateConnectorLines());
    });
    this.portraitPlaceholder = placeholder;

    frame.append(image, placeholder);
    const cornerSize = qmPortraitCornerSize(portraitScale);
    this.portraitCorners = [
      qmBuildPortraitCornerAccent("top left", cornerSize),
      qmBuildPortraitCornerAccent("top right", cornerSize),
      qmBuildPortraitCornerAccent("bottom left", cornerSize),
      qmBuildPortraitCornerAccent("bottom right", cornerSize),
    ];
    wrapper.append(frame, ...this.portraitCorners);
    return wrapper;
  },

  // Head/Eyes/Ears/Neck sit in a row above the portrait, Belt/Socks/Feet below,
  // and the three extras in a row under that. The inner clothing slots are
  // layer stacks (_buildClothingLayerStack). The remaining 5 pairs
  // (QM_OVERLAY_SLOT_PAIRS) sit in columns
  // to either side, stretched (alignItems: "stretch" on middleRow) to match
  // whatever the portrait's own real rendered height turns out to be, then
  // spread evenly across that matched height (space-between) — there's no
  // way to pin a slot to a real anatomical position without pose analysis,
  // since personas vary in aspect ratio, so this is the practical
  // alternative. `this.portraitWrapper` itself is cached/reused (not
  // rebuilt here) so the avatar <img> element survives every repaint.
  _buildEquippedSection() {
    const wrapper = document.createElement("div");
    Object.assign(wrapper.style, {
      display: "flex",
      flexDirection: "column",
      gap: "6px",
      alignItems: "center",
      position: "relative",
    });

    // Reset fresh each rebuild — _buildOverlaySlotBox populates this as it
    // creates each box, keyed by slot, so _updateConnectorLines knows which
    // element to measure and which frame edge it should reach toward without
    // re-deriving "which side is this slot on" from scratch every time.
    this.equippedSlotBoxRefs = new Map();

    // Painted first so slot boxes/portrait (opaque, drawn after in DOM
    // order) sit visually on top of the lines rather than the lines
    // crossing over them — only the small connection nodes are meant to
    // read as touching an edge. Absolutely positioned to fill `wrapper`
    // exactly (inset: 0), remeasured by _updateConnectorLines once real
    // layout exists — building the lines here would just measure zeros,
    // since nothing's attached to the document yet at this point.
    const connectorSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    // width/height: 100% is load-bearing, not redundant with inset: 0 — SVG
    // is a replaced element, and a replaced element's auto-height under
    // position:absolute falls back to its intrinsic size (an SVG's default
    // is literally 300x150, the same classic default <canvas> has) rather
    // than actually stretching to the containing block the way an ordinary
    // div would. Confirmed live: inset: 0 alone silently clipped every line
    // past the first ~150px.
    Object.assign(connectorSvg.style, {
      position: "absolute",
      inset: "0",
      width: "100%",
      height: "100%",
      pointerEvents: "none",
    });
    this.connectorSvg = connectorSvg;
    wrapper.appendChild(connectorSvg);

    const topRow = document.createElement("div");
    Object.assign(topRow.style, { display: "flex", gap: "4px", justifyContent: "center", flexWrap: "wrap" });
    for (const slot of QM_OVERLAY_TOP_SLOTS) {
      const box = this._buildOverlaySlotBox(slot);
      this.equippedSlotBoxRefs.set(slot, { element: box, side: "top" });
      topRow.appendChild(box);
    }
    wrapper.appendChild(topRow);

    const middleRow = document.createElement("div");
    Object.assign(middleRow.style, {
      display: "flex",
      gap: "8px",
      alignItems: "stretch",
      justifyContent: "center",
      width: "100%",
    });

    // Aligned toward the portrait, so the clothing stacks (wider than one box)
    // stay in line with the rest of their column and extend outward.
    const leftColumn = document.createElement("div");
    Object.assign(leftColumn.style, {
      display: "flex",
      flexDirection: "column",
      justifyContent: "space-between",
      alignItems: "flex-end",
    });
    const rightColumn = document.createElement("div");
    Object.assign(rightColumn.style, {
      display: "flex",
      flexDirection: "column",
      justifyContent: "space-between",
      alignItems: "flex-start",
    });
    for (const [leftSlot, rightSlot] of QM_OVERLAY_SLOT_PAIRS) {
      // A pair always shares one group (or neither has one) — see
      // QM_OVERLAY_SLOT_PAIRS's own comment — so checking the left slot
      // alone is enough to decide the whole row.
      if (!QM.state.slotVisible(leftSlot)) continue;
      leftColumn.appendChild(this._buildSideEntry(leftSlot, "left"));
      rightColumn.appendChild(this._buildSideEntry(rightSlot, "right"));
    }

    middleRow.append(leftColumn, this.portraitWrapper, rightColumn);
    wrapper.appendChild(middleRow);

    const bottomRow = document.createElement("div");
    Object.assign(bottomRow.style, { display: "flex", gap: "4px", justifyContent: "center", flexWrap: "wrap" });
    for (const slot of QM_OVERLAY_BOTTOM_SLOTS) {
      const box = this._buildOverlaySlotBox(slot);
      this.equippedSlotBoxRefs.set(slot, { element: box, side: "bottom" });
      bottomRow.appendChild(box);
    }
    wrapper.appendChild(bottomRow);

    // Below the bottom row and not wired to the portrait: a connector line
    // from here would have to cross the boxes above it.
    const extrasRow = document.createElement("div");
    Object.assign(extrasRow.style, { display: "flex", gap: "4px", justifyContent: "center", flexWrap: "wrap" });
    for (const slot of QM_OVERLAY_EXTRA_SLOTS) extrasRow.appendChild(this._buildOverlaySlotBox(slot));
    wrapper.appendChild(extrasRow);

    // Moved here from the Outfits column header (Save) and the Equipped
    // column header (Unequip All) — both act on the current equip state,
    // so both live beside it now instead of split across two different
    // column headers.
    const actionsRow = document.createElement("div");
    Object.assign(actionsRow.style, { display: "flex", gap: "6px", justifyContent: "center", marginTop: "4px" });
    const saveOutfitButton = QM.button("Save current outfit", {
      bg: QM_COLOR_SUCCESS,
      fg: QM_COLOR_SUCCESS_FG,
    });
    saveOutfitButton.addEventListener("click", () => this._openSaveOutfitModal());
    const unequipAllButton = QM.button("Unequip all", {
      bg: "var(--secondary, transparent)",
      fg: "var(--secondary-foreground, inherit)",
      border: true,
    });
    unequipAllButton.addEventListener("click", () => QM.state.unequipAll());
    actionsRow.append(saveOutfitButton, unequipAllButton);
    wrapper.appendChild(actionsRow);

    return wrapper;
  },

  // One side-column entry, registered for its connector line: a slot box, or
  // for an inner clothing slot its whole layer stack, so the line never moves
  // and lights up for whichever of the stack's layers is selected.
  _buildSideEntry(slot, side) {
    const layers = QM_OVERLAY_SLOT_LAYERS[slot];
    const element = layers ? this._buildClothingLayerStack(slot, side) : this._buildOverlaySlotBox(slot);
    this.equippedSlotBoxRefs.set(slot, { element, side, slots: layers ? [slot, ...layers] : [slot] });
    return element;
  },

  // The layer shown in front: the one the user picked, else the outermost
  // one worn (what others actually see), else the inner one.
  _clothingFrontSlot(innerSlot) {
    const outerFirst = [innerSlot, ...QM_OVERLAY_SLOT_LAYERS[innerSlot]].reverse();
    return this._clothingFront[innerSlot] ?? outerFirst.find((slot) => QM.state.itemInSlot(slot)) ?? innerSlot;
  },

  // An inner clothing slot and its QM_OVERLAY_SLOT_LAYERS as stacked cards: the
  // front layer is a full slot box, the others narrow spines. Order is fixed
  // inside out from the portrait (inner nearest), so the stack's footprint
  // and the inner layer's connector edge stay put whichever card is in front.
  _buildClothingLayerStack(innerSlot, side) {
    const insideOut = [innerSlot, ...QM_OVERLAY_SLOT_LAYERS[innerSlot]];
    const onScreen = side === "left" ? [...insideOut].reverse() : insideOut;
    const front = this._clothingFrontSlot(innerSlot);
    const frontIndex = onScreen.indexOf(front);
    const stack = document.createElement("div");
    Object.assign(stack.style, { display: "flex", alignItems: "stretch" });
    onScreen.forEach((slot, index) => {
      const element =
        index === frontIndex
          ? this._buildClothingLayerCard(slot, innerSlot, side, onScreen[index - 1], onScreen[index + 1])
          : this._buildClothingLayerSpine(slot, innerSlot, index < frontIndex ? "right" : "left");
      // Each element overlaps the one before it; nearer the front card sits on top.
      Object.assign(element.style, {
        position: "relative",
        zIndex: String(onScreen.length - Math.abs(index - frontIndex)),
        marginLeft: index > 0 ? `-${QM_LAYER_SPINE_OVERLAP}px` : "0",
      });
      stack.appendChild(element);
    });
    return stack;
  },

  _buildClothingLayerCard(slot, innerSlot, side, leftSlot, rightSlot) {
    const card = this._buildOverlaySlotBox(slot);
    if (leftSlot) card.appendChild(this._buildClothingLayerArrow(innerSlot, leftSlot, "left"));
    if (rightSlot) card.appendChild(this._buildClothingLayerArrow(innerSlot, rightSlot, "right"));
    const move = this._clothingFrontMove;
    if (move && move.slot === slot) {
      this._clothingFrontMove = null;
      // Slides in from where its spine was: outward from the portrait or back toward it.
      const offset = (move.outward ? 1 : -1) * (side === "right" ? 1 : -1) * 10;
      card.animate(
        [
          { transform: `translateX(${offset}px)`, opacity: 0.6 },
          { transform: "translateX(0)", opacity: 1 },
        ],
        { duration: 150, easing: "ease-out" },
      );
    }
    return card;
  },

  _buildClothingLayerArrow(innerSlot, targetSlot, direction) {
    const arrow = document.createElement("button");
    arrow.type = "button";
    arrow.textContent = direction === "left" ? "‹" : "›";
    arrow.title = `Show ${QM_OVERLAY_SLOT_LABELS[targetSlot]}`;
    arrow.setAttribute("aria-label", arrow.title);
    Object.assign(arrow.style, {
      position: "absolute",
      top: "46px", // the middle of the 92px image area
      [direction]: "2px",
      transform: "translateY(-50%)",
      zIndex: "2",
      width: "18px",
      height: "30px",
      padding: "0",
      border: "none",
      borderRadius: "var(--radius, 4px)",
      background: "var(--primary, #444)",
      color: "var(--primary-foreground, #fff)",
      fontFamily: "inherit",
      fontSize: "18px",
      lineHeight: "28px",
      opacity: "0.9",
      cursor: "pointer",
    });
    arrow.addEventListener("click", (event) => {
      event.stopPropagation(); // not a click on the card itself, which selects it
      this._showClothingLayer(innerSlot, targetSlot);
    });
    return arrow;
  },

  // A back layer: its short name written vertically, outlined like a slot box
  // (accent when something's worn there). Clicking brings it to the front.
  // `coveredSide` is the edge tucked under its neighbour, padded so the text
  // centres in the part that shows.
  _buildClothingLayerSpine(slot, innerSlot, coveredSide) {
    const item = QM.state.itemInSlot(slot);
    const spine = document.createElement("button");
    spine.type = "button";
    spine.title = `${QM_OVERLAY_SLOT_LABELS[slot]}: ${item ? item.name : "empty"}`;
    spine.setAttribute("aria-label", `Show ${spine.title}`);
    Object.assign(spine.style, {
      width: `${QM_LAYER_SPINE_WIDTH}px`,
      padding: "0",
      [coveredSide === "left" ? "paddingLeft" : "paddingRight"]: `${QM_LAYER_SPINE_OVERLAP}px`,
      boxSizing: "border-box",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      borderRadius: "var(--radius, 4px)",
      background: "#000",
      color: "#f2f2f2",
      border: item ? "1px solid var(--primary, #444)" : "1px solid rgba(255, 255, 255, 0.22)",
      fontFamily: "inherit",
      fontSize: "9px",
      textTransform: "uppercase",
      letterSpacing: "0.02em",
      lineHeight: "1.2",
      cursor: "pointer",
    });
    const text = document.createElement("span");
    text.textContent = QM_OVERLAY_SLOT_LABEL_LINES[slot][0];
    Object.assign(text.style, { writingMode: "vertical-rl", transform: "rotate(180deg)", whiteSpace: "nowrap" });
    spine.appendChild(text);
    spine.addEventListener("click", () => this._showClothingLayer(innerSlot, slot));
    return spine;
  },

  // Brings a layer to the front. A selection inside this stack is cleared
  // (with its Bag slot search) so a selected card is never hidden behind another.
  _showClothingLayer(innerSlot, slot) {
    const insideOut = [innerSlot, ...QM_OVERLAY_SLOT_LAYERS[innerSlot]];
    const previous = this._clothingFrontSlot(innerSlot);
    if (slot === previous) return;
    this._clothingFront[innerSlot] = slot;
    this._clothingFrontMove = { slot, outward: insideOut.indexOf(slot) > insideOut.indexOf(previous) };
    if (insideOut.includes(this.selectedSlot)) {
      this.selectedSlot = null;
      if (this.bagSearchMode === "slot") {
        this.bagSearchMode = "name";
        this.bagSearchQuery = "";
      }
    }
    this._paint();
  },

  // Called (via requestAnimationFrame, so real layout exists) after every
  // _buildEquippedSection() attach, after a Thumbnail Size change, and after
  // the portrait image itself finishes loading (the one case that changes
  // the frame's rendered size without going through a full section
  // rebuild). Fully rebuilds the connector SVG's contents every time rather
  // than trying to incrementally patch it — geometry can change for enough
  // different reasons (selection, equip state, resize, image load) that a
  // full recompute is simpler and cheap enough at this scale (a couple dozen
  // slots).
  _updateConnectorLines() {
    const svg = this.connectorSvg;
    const frame = this.portraitFrame;
    if (!svg || !frame || !svg.isConnected) return;
    const containerRect = svg.getBoundingClientRect();
    const frameRect = frame.getBoundingClientRect();
    if (containerRect.width === 0 || containerRect.height === 0) return;
    svg.setAttribute("width", String(containerRect.width));
    svg.setAttribute("height", String(containerRect.height));
    // Load-bearing, not redundant with the width/height attributes above —
    // confirmed live: without an explicit viewBox, this svg's internal
    // coordinate mapping becomes unreliable specifically under the dock's own
    // UI Size zoom (S/L, not M) — the width/height attributes alone aren't
    // enough to pin "1 user unit = 1 real pixel" once an ancestor's CSS zoom
    // is anything other than 1. A viewBox matching the same dimensions forces
    // that mapping explicitly, which fixed it at both zoom factors tested.
    svg.setAttribute("viewBox", `0 0 ${containerRect.width} ${containerRect.height}`);
    svg.replaceChildren();

    // Frame edges in container-relative coordinates.
    const frameLeft = frameRect.left - containerRect.left;
    const frameTop = frameRect.top - containerRect.top;
    const frameRight = frameLeft + frameRect.width;
    const frameBottom = frameTop + frameRect.height;

    // Boxes on the same side are distributed across the matching frame edge
    // in the same relative order they appear on screen (top-to-bottom for
    // the side columns, left-to-right for the top/bottom rows) — a fan of
    // distinct connection points, not every line converging on one spot.
    const bySide = { top: [], bottom: [], left: [], right: [] };
    for (const [slot, ref] of this.equippedSlotBoxRefs) {
      if (!ref.element.isConnected) continue;
      bySide[ref.side].push({ slot, rect: ref.element.getBoundingClientRect() });
    }
    bySide.top.sort((a, b) => a.rect.left - b.rect.left);
    bySide.bottom.sort((a, b) => a.rect.left - b.rect.left);
    bySide.left.sort((a, b) => a.rect.top - b.rect.top);
    bySide.right.sort((a, b) => a.rect.top - b.rect.top);

    const qmFrameSpread = (list, from, to) =>
      list.map((entry, index) => from + ((to - from) * (index + 1)) / (list.length + 1));

    const topPoints = qmFrameSpread(bySide.top, frameLeft + 6, frameRight - 6);
    const bottomPoints = qmFrameSpread(bySide.bottom, frameLeft + 6, frameRight - 6);
    const leftPoints = qmFrameSpread(bySide.left, frameTop + 6, frameBottom - 6);
    const rightPoints = qmFrameSpread(bySide.right, frameTop + 6, frameBottom - 6);

    const qmDrawConnector = (selected, side, boxX, boxY, frameX, frameY) => {
      const opacity = selected ? 0.85 : 0.32;
      const midX = (boxX + frameX) / 2;
      const midY = (boxY + frameY) / 2;
      // A gentle bow rather than a straight segment. Fixed axis-aligned
      // offset, not perpendicular-to-this-line's-own-direction (the
      // previous approach) — a per-line perpendicular flips sign between
      // the left and right columns (their dx has opposite sign), which
      // rotates the curve 180° instead of mirroring it: left bowed down,
      // right bowed up, an visibly asymmetric pair rather than a matched
      // one. A fixed bow direction per side-group is trivially mirror-
      // symmetric instead — left/right always bow the same vertical way,
      // top/bottom always bow the same horizontal way.
      const length = Math.hypot(frameX - boxX, frameY - boxY) || 1;
      const bow = Math.min(10, length * 0.12);
      const curveX = side === "top" || side === "bottom" ? midX + bow : midX;
      const curveY = side === "left" || side === "right" ? midY + bow : midY;

      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", `M ${boxX} ${boxY} Q ${curveX} ${curveY} ${frameX} ${frameY}`);
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", "var(--primary, #7a5cff)");
      path.setAttribute("stroke-width", selected ? "1.6" : "1");
      path.setAttribute("opacity", String(opacity));
      svg.appendChild(path);

      for (const [x, y] of [
        [boxX, boxY],
        [frameX, frameY],
      ]) {
        const node = document.createElementNS("http://www.w3.org/2000/svg", "circle");
        node.setAttribute("cx", String(x));
        node.setAttribute("cy", String(y));
        node.setAttribute("r", selected ? "2.4" : "1.8");
        node.setAttribute("fill", "var(--primary, #7a5cff)");
        node.setAttribute("opacity", String(opacity));
        svg.appendChild(node);
      }
    };

    for (const [slot, ref] of this.equippedSlotBoxRefs) {
      if (!ref.element.isConnected) continue;
      const box = ref.element.getBoundingClientRect();
      const boxX = box.left - containerRect.left + box.width / 2;
      const boxY = box.top - containerRect.top + box.height / 2;
      // A clothing stack lights up for whichever of its layers is selected.
      const selected = (ref.slots ?? [slot]).includes(this.selectedSlot);
      if (ref.side === "top") {
        const index = bySide.top.findIndex((entry) => entry.slot === slot);
        qmDrawConnector(selected, "top", boxX, box.bottom - containerRect.top, topPoints[index], frameTop);
      } else if (ref.side === "bottom") {
        const index = bySide.bottom.findIndex((entry) => entry.slot === slot);
        qmDrawConnector(selected, "bottom", boxX, box.top - containerRect.top, bottomPoints[index], frameBottom);
      } else if (ref.side === "left") {
        const index = bySide.left.findIndex((entry) => entry.slot === slot);
        qmDrawConnector(selected, "left", box.right - containerRect.left, boxY, frameLeft, leftPoints[index]);
      } else if (ref.side === "right") {
        const index = bySide.right.findIndex((entry) => entry.slot === slot);
        qmDrawConnector(selected, "right", box.left - containerRect.left, boxY, frameRight, rightPoints[index]);
      }
    }
  },

  // One equip-slot overlay box, in one of three visual states: empty
  // (neutral border), equipped (theme-accent border — QM.button()'s own
  // default fill, matching the Equip button beside it), or selected
  // (stronger accent + glow, this.selectedSlot === slot — set by clicking
  // the box body). Selecting reveals the bag picker inline, whether the
  // slot's empty or already occupied (swap, not just fill); an equipped
  // slot always shows a small "×" badge to unequip directly, whether
  // selected or not.
  //
  // The item's own image (same by-name lookup item cards use), or the
  // slot's fallback pictogram, fills the whole imageArea — the slot name
  // and item name/"Empty" are overlay bands top and bottom, each with their
  // OWN small translucent backing (not one dimming layer across the whole
  // box), so the image reads clearly in the gap between the two bands
  // rather than sitting under a single uniform tint. Dark/semi-transparent
  // regardless of the app's own light/dark theme — this sits on top of a
  // photo of unknown brightness, so it needs its own reliable contrast
  // rather than following var(--card)/var(--foreground), the same
  // reasoning a photo-overlay caption uses elsewhere.
  _buildOverlaySlotBox(slot) {
    const equippedItem = QM.state.itemInSlot(slot);
    const selected = this.selectedSlot === slot;

    const box = document.createElement("div");
    Object.assign(box.style, {
      position: "relative",
      display: "flex",
      flexDirection: "column",
      alignItems: "stretch",
      gap: "4px",
      width: "92px",
      borderRadius: "var(--radius, 4px)",
      cursor: "pointer",
      boxSizing: "border-box",
      pointerEvents: "auto",
      color: "#f2f2f2",
      ...(selected
        ? {
            border: "2px solid var(--ring, var(--primary, #444))",
            boxShadow: "0 0 8px color-mix(in srgb, var(--primary, #444) 55%, transparent)",
          }
        : equippedItem
          ? { border: "1px solid var(--primary, #444)" }
          : { border: "1px solid rgba(255, 255, 255, 0.22)" }),
    });
    box.addEventListener("click", (event) => {
      if (event.target.closest("[data-qm-unequip]")) return; // the × badge handles its own click
      const nowSelecting = !selected;
      this.selectedSlot = nowSelecting ? slot : null;
      // Selecting a slot searches the Bag for exactly what could fill it —
      // a real navigational shortcut, not just a visual highlight.
      // Deselecting that same slot (clicking it again) clears that search
      // back out rather than leaving a stale filter the user has to notice
      // and clear by hand — the slot-driven search and the slot's own
      // selected state are meant to track each other.
      if (nowSelecting) {
        this.bagSearchMode = "slot";
        this.bagSearchQuery = QM_SLOT_LABELS[slot];
        // Only a wearable (defaultSlot set) can ever fill a slot, so jump
        // the Bag to that tab too — otherwise the shortcut could land the
        // user on an empty Items/Stored tab even though matches exist.
        this.bagTab = "wearables";
      } else {
        this.bagSearchMode = "name";
        this.bagSearchQuery = "";
      }
      this._paint();
    });

    // Fixed square, clipped to its own rounding — only this element clips
    // (not `box` itself), so the unequip badge below can still hang
    // slightly outside it (negative offset, like before) without being cut
    // off.
    const imageArea = document.createElement("div");
    Object.assign(imageArea.style, {
      position: "relative",
      width: "100%",
      height: "92px",
      overflow: "hidden",
      borderRadius: "var(--radius, 4px)",
      background: "rgba(15, 15, 18, 0.72)",
    });

    // Fills imageArea the same way a real equipped-item photo does (the
    // equipped item's <img> below and this share the same box), not a small
    // centered icon with margin around it — the bundled slot artwork is a
    // real illustrated image now, not a plain glyph, so it should read the
    // same way a real item photo would rather than looking noticeably
    // smaller/"funkier" next to one. width/height: 100% is load-bearing
    // here, not just objectFit — an absolutely positioned <img> only
    // stretches to fill inset: 0 when its own width/height are explicitly
    // set too (the same replaced-element sizing quirk the connector-line
    // SVG overlay hit earlier).
    const qmCenterFallbackIcon = () => {
      const fallback = QM.buildSlotIconRaster(slot, 92);
      Object.assign(fallback.style, {
        position: "absolute",
        inset: "0",
        width: "100%",
        height: "100%",
        objectFit: "cover",
      });
      // Always the bottom-most layer in imageArea, whether this runs now
      // (empty slot, before the label bands exist yet) or later from the
      // equipped item's <img> error handler below (after the bands are
      // already in the DOM) -- appendChild in that second case would paint
      // the fallback OVER the bands instead of behind them.
      imageArea.prepend(fallback);
    };

    if (equippedItem && QM._missingItemImageIds.has(equippedItem.id)) {
      qmCenterFallbackIcon();
    } else if (equippedItem) {
      // Same by-name image lookup item cards use (QM.itemImageUrl). On a
      // 404 (no matching image, uploaded or pack), falls back to the
      // slot's own plain pictogram rather than leaving the area blank.
      const img = document.createElement("img");
      img.alt = equippedItem.name;
      Object.assign(img.style, {
        position: "absolute",
        inset: "0",
        width: "100%",
        height: "100%",
        objectFit: "cover",
        display: "block",
      });
      img.addEventListener("error", (event) => {
        if (!event.qmRetryable) QM._missingItemImageIds.add(equippedItem.id);
        img.remove();
        qmCenterFallbackIcon();
      });
      QM.setImageSrc(img, QM.itemImageUrl(QM.state.chatId, QM_OWNER_ID, equippedItem.id));
      imageArea.appendChild(img);
    } else {
      qmCenterFallbackIcon();
    }

    // Pre-split into explicit lines (QM_OVERLAY_SLOT_LABEL_LINES), not left
    // to natural wrapping — see that constant's own comment for why: at a
    // fixed box width, different first-word lengths wrapped inconsistently
    // between a pair's two labels, throwing the two columns out of
    // alignment with each other.
    const topBand = document.createElement("div");
    Object.assign(topBand.style, {
      position: "absolute",
      top: "0",
      left: "0",
      right: "0",
      padding: "2px 3px",
      background: "rgba(0, 0, 0, 0.55)",
      textAlign: "center",
    });
    const label = document.createElement("span");
    Object.assign(label.style, {
      display: "block",
      fontSize: "9px",
      textTransform: "uppercase",
      letterSpacing: "0.02em",
      lineHeight: "1.2",
      color: "rgba(255, 255, 255, 0.85)",
    });
    const labelLines = QM_OVERLAY_SLOT_LABEL_LINES[slot];
    labelLines.forEach((line, index) => {
      if (index > 0) label.appendChild(document.createElement("br"));
      label.appendChild(document.createTextNode(line));
    });
    topBand.appendChild(label);
    imageArea.appendChild(topBand);

    const bottomBand = document.createElement("div");
    Object.assign(bottomBand.style, {
      position: "absolute",
      bottom: "0",
      left: "0",
      right: "0",
      padding: "2px 3px",
      background: "rgba(0, 0, 0, 0.55)",
      textAlign: "center",
    });
    const status = document.createElement("span");
    status.textContent = equippedItem ? equippedItem.name : "Empty";
    if (equippedItem) status.title = equippedItem.name;
    Object.assign(status.style, {
      display: "block",
      fontSize: "10px",
      fontWeight: equippedItem ? "600" : "400",
      fontStyle: equippedItem ? "normal" : "italic",
      maxWidth: "100%",
      overflow: "hidden",
      textOverflow: "ellipsis",
      whiteSpace: "nowrap",
      color: equippedItem ? "#f2f2f2" : "rgba(255, 255, 255, 0.7)",
    });
    bottomBand.appendChild(status);
    imageArea.appendChild(bottomBand);

    box.appendChild(imageArea);

    if (equippedItem) {
      const unequipButton = document.createElement("button");
      unequipButton.type = "button";
      unequipButton.dataset.qmUnequip = "true";
      unequipButton.textContent = "×";
      const unequipLabel = `Unequip ${QM_OVERLAY_SLOT_LABELS[slot]}`;
      unequipButton.title = unequipLabel;
      unequipButton.setAttribute("aria-label", unequipLabel);
      Object.assign(unequipButton.style, {
        position: "absolute",
        top: "-6px",
        right: "-6px",
        width: "16px",
        height: "16px",
        lineHeight: "14px",
        padding: "0",
        fontSize: "12px",
        borderRadius: "50%",
        cursor: "pointer",
        background: QM_COLOR_DANGER,
        color: QM_COLOR_DANGER_FG,
        border: "none",
      });
      unequipButton.addEventListener("click", () => {
        QM.state.updateItem(equippedItem.id, { location: "bag" });
        if (selected) this.selectedSlot = null;
      });
      box.appendChild(unequipButton);
    }

    if (selected) {
      const bagItems = QM.state.bagItems();
      const select = document.createElement("select");
      select.disabled = bagItems.length === 0;
      Object.assign(select.style, {
        width: "100%",
        marginTop: "2px",
        fontSize: "9px",
        boxSizing: "border-box",
        borderRadius: "3px",
        background: "rgba(255, 255, 255, 0.1)",
        color: "#f2f2f2",
        border: "1px solid rgba(255, 255, 255, 0.3)",
        colorScheme: "dark",
      });
      const placeholderOption = document.createElement("option");
      placeholderOption.value = "";
      placeholderOption.textContent = bagItems.length === 0 ? "(bag empty)" : "Equip…";
      select.appendChild(placeholderOption);
      for (const item of bagItems) {
        const option = document.createElement("option");
        option.value = item.id;
        option.textContent = item.name;
        select.appendChild(option);
      }
      select.addEventListener("change", () => {
        const itemId = select.value;
        if (itemId) {
          QM.state.updateItem(itemId, { location: `equipped:${slot}` });
          this.selectedSlot = null;
        }
      });
      const field = QM.hostControl(
        select,
        `Equip ${QM_OVERLAY_SLOT_LABELS[slot]}`,
        "qm-host-select qm-host-select--slot",
      );
      // Don't toggle selection off under the open dropdown.
      field.addEventListener("click", (event) => event.stopPropagation());
      box.appendChild(field);
    }

    return box;
  },

  // Name-only, unlike the Bag's name/slot toggle — outfits have no "slot"
  // dimension to search by, so there's nothing for a second mode to filter
  // against.
  _buildOutfitSearchRow() {
    const row = document.createElement("div");
    Object.assign(row.style, { display: "flex", alignItems: "center", gap: "6px", marginBottom: "8px" });
    const searchInput = QM.smallInput("input");
    searchInput.type = "text";
    searchInput.placeholder = "Search...";
    searchInput.value = this.outfitSearchQuery;
    searchInput.style.flex = "1";
    searchInput.addEventListener("input", () => {
      this.outfitSearchQuery = searchInput.value;
      this.outfitsContainer.replaceChildren(this._buildOutfitsList());
    });
    this.outfitSearchInput = searchInput;

    const buildWardrobeButton = QM.button("Build wardrobe…", { border: true });
    buildWardrobeButton.addEventListener("click", () => this._openWardrobeBuilder());
    row.append(searchInput, buildWardrobeButton);
    return row;
  },

  _applyOutfitSearch() {
    if (this.outfitSearchInput && this.outfitSearchInput.value !== this.outfitSearchQuery) {
      this.outfitSearchInput.value = this.outfitSearchQuery;
    }
  },

  // Shows whichever of inventoryView/settingsView matches this.activeView
  // and updates the tab buttons' active styling -- called once at initial
  // build and again on every tab click. Both views stay built (not
  // rebuilt/discarded on switch), same reasoning as everywhere else in this
  // file that avoids losing in-progress state (an open equip-slot picker,
  // an unsaved textarea edit) to an unnecessary rebuild.
  _applyActiveView() {
    if (!this.inventoryView || !this.settingsView || !this.viewTabButtons) return;
    this.inventoryView.style.display = this.activeView === "inventory" ? "" : "none";
    this.settingsView.style.display = this.activeView === "settings" ? "" : "none";
    for (const [key, button] of Object.entries(this.viewTabButtons)) {
      const active = key === this.activeView;
      button.style.background = active ? "var(--primary, #444)" : "var(--secondary, transparent)";
      button.style.color = active ? "var(--primary-foreground, #fff)" : "var(--secondary-foreground, inherit)";
      button.style.border = active ? "none" : "1px solid var(--border, rgba(0,0,0,0.2))";
    }
  },

  _buildOutfitsList() {
    const list = document.createElement("ul");
    Object.assign(list.style, {
      listStyle: "none",
      margin: "0",
      padding: "0",
      display: "flex",
      flexDirection: "column",
      gap: "6px",
    });

    const query = this.outfitSearchQuery.trim().toLowerCase();
    let outfits = QM.state.sortedOutfits();
    if (query) outfits = outfits.filter((outfit) => outfit.name.toLowerCase().includes(query));
    if (outfits.length === 0) {
      const empty = QM.textNode(query ? "No matching outfits." : "No saved outfits yet.");
      empty.style.color = "var(--muted-foreground, currentcolor)";
      empty.style.margin = "0";
      list.appendChild(empty);
      return list;
    }

    for (const outfit of outfits) {
      list.appendChild(this._buildOutfitRow(outfit));
    }
    return list;
  },

  // A small clickable thumbnail (or a dashed placeholder when unset) that
  // opens the Generate/Upload choice modal for this outfit's portrait, plus
  // a "×" to remove it. Compression happens client-side (QM.compressImageFile)
  // before the upload call — the server only validates size/type, it never
  // resizes. The hidden fileInput below is reused as-is by the modal's own
  // "Upload" choice (12-image-gen.js) — this control's own upload logic is
  // untouched either way.
  // sizePx follows QM_THUMBNAIL_SIZES[this.thumbnailSize] — same S/M/L
  // control that sizes item-card placeholders, so the two stay visually
  // consistent with each other.
  _buildOutfitPortraitControl(outfit, sizePx) {
    const wrapper = document.createElement("div");
    Object.assign(wrapper.style, {
      position: "relative",
      flexShrink: "0",
      width: `${sizePx}px`,
      height: `${sizePx}px`,
    });

    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = "image/png,image/jpeg,image/webp";
    fileInput.style.display = "none";
    fileInput.addEventListener("change", async () => {
      const file = fileInput.files && fileInput.files[0];
      fileInput.value = "";
      if (!file) return;
      try {
        const dataUrl = await QM.compressImageFile(file);
        await QM.state.uploadOutfitPortrait(outfit.id, dataUrl);
      } catch (error) {
        QM.state.error = error && error.message ? error.message : String(error);
        QM.state._notify();
      }
    });

    const thumbButton = document.createElement("button");
    thumbButton.type = "button";
    thumbButton.title = outfit.portraitFile ? "Replace portrait" : "Add portrait";
    Object.assign(thumbButton.style, {
      width: `${sizePx}px`,
      height: `${sizePx}px`,
      padding: "0",
      cursor: "pointer",
      borderRadius: "var(--radius, 4px)",
      overflow: "hidden",
      background: "var(--muted, rgba(128,128,128,0.15))",
      border: outfit.portraitFile
        ? "1px solid var(--border, rgba(128,128,128,0.3))"
        : "1px dashed var(--border, rgba(128,128,128,0.4))",
    });
    thumbButton.addEventListener("click", () =>
      this._openImageGenModal({ kind: "outfit", subjectId: outfit.id, fileInput }),
    );

    if (outfit.portraitFile) {
      const thumb = document.createElement("img");
      thumb.alt = `${outfit.name} portrait`;
      QM.setImageSrc(thumb, QM.outfitPortraitUrl(QM.state.chatId, QM_OWNER_ID, outfit.id));
      Object.assign(thumb.style, { width: "100%", height: "100%", objectFit: "cover", display: "block" });
      thumbButton.appendChild(thumb);
    } else {
      thumbButton.textContent = "+";
      Object.assign(thumbButton.style, {
        fontSize: `${Math.round(sizePx * 0.4)}px`,
        lineHeight: "1",
        color: "var(--muted-foreground, currentcolor)",
      });
    }

    wrapper.append(thumbButton, fileInput);

    if (outfit.portraitFile) {
      const removeButton = document.createElement("button");
      removeButton.type = "button";
      removeButton.title = "Remove portrait";
      removeButton.textContent = "×";
      Object.assign(removeButton.style, {
        position: "absolute",
        top: "-6px",
        right: "-6px",
        width: "14px",
        height: "14px",
        lineHeight: "12px",
        padding: "0",
        fontSize: "11px",
        borderRadius: "50%",
        cursor: "pointer",
        background: QM_COLOR_DANGER,
        color: QM_COLOR_DANGER_FG,
        border: "none",
      });
      removeButton.addEventListener("click", async () => {
        const message = "Remove this outfit's portrait? This can't be undone.";
        if (await hostConfirm({ message, tone: "destructive" })) QM.state.deleteOutfitPortrait(outfit.id);
      });
      wrapper.appendChild(removeButton);
    }

    return wrapper;
  },

  // The server picks the file (server.mjs's resolveItemImage): the item's saved
  // upload or generation, else a name match, uploaded or from an image pack. So
  // the client doesn't know in advance whether one exists; it just tries the
  // URL and falls back to the dashed placeholder on a 404 via onerror/onload.
  // Clicking the thumbnail opens the Generate/Upload choice modal
  // (12-image-gen.js); the hidden fileInput below is reused as-is by its own
  // "Upload" choice. The corner button is [i] (details and Unlink) on a bag
  // card, and × in the item editor, where `onRemove` asks Delete or Unlink.
  _buildItemImageControl(item, sizePx, { onRemove } = {}) {
    const wrapper = document.createElement("div");
    Object.assign(wrapper.style, {
      position: "relative",
      flexShrink: "0",
      width: `${sizePx}px`,
      height: `${sizePx}px`,
    });

    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = "image/png,image/jpeg,image/webp";
    fileInput.style.display = "none";
    fileInput.addEventListener("change", async () => {
      const file = fileInput.files && fileInput.files[0];
      fileInput.value = "";
      if (!file) return;
      try {
        const dataUrl = await QM.compressImageFile(file);
        await QM.state.uploadItemImage(item.id, dataUrl, "uploaded");
      } catch (error) {
        QM.state.error = error && error.message ? error.message : String(error);
        QM.state._notify();
      }
    });

    const thumbButton = document.createElement("button");
    thumbButton.type = "button";
    thumbButton.title = "Add or replace image";
    Object.assign(thumbButton.style, {
      width: `${sizePx}px`,
      height: `${sizePx}px`,
      padding: "0",
      cursor: "pointer",
      borderRadius: "var(--radius, 4px)",
      overflow: "hidden",
      background: "var(--muted, rgba(128,128,128,0.15))",
      border: "1px dashed var(--border, rgba(128,128,128,0.4))",
    });
    thumbButton.addEventListener("click", () =>
      this._openImageGenModal({ kind: "item", subjectId: item.id, fileInput }),
    );

    const placeholderMark = document.createElement("span");
    placeholderMark.textContent = "+";
    Object.assign(placeholderMark.style, {
      fontSize: `${Math.round(sizePx * 0.4)}px`,
      lineHeight: "1",
      color: "var(--muted-foreground, currentcolor)",
    });
    thumbButton.appendChild(placeholderMark);

    // The editor gets ×, a bag card gets [i].
    let cornerButton;
    if (onRemove) {
      cornerButton = document.createElement("button");
      cornerButton.type = "button";
      cornerButton.title = "Delete or unlink this image";
      cornerButton.textContent = "×";
      Object.assign(cornerButton.style, {
        position: "absolute",
        top: "-6px",
        right: "-6px",
        width: "14px",
        height: "14px",
        lineHeight: "12px",
        padding: "0",
        fontSize: "11px",
        borderRadius: "50%",
        cursor: "pointer",
        background: QM_COLOR_DANGER,
        color: QM_COLOR_DANGER_FG,
        border: "none",
        display: "none",
      });
      cornerButton.addEventListener("click", () => onRemove());
    } else {
      cornerButton = this._buildItemImageInfoBadge(item);
    }
    // A saved file that's gone still gets its corner button, so it can be unlinked.
    if (item.imageFile) cornerButton.style.display = onRemove ? "block" : "inline-flex";

    // No matching image (uploaded or pack) — fall back to that item's own
    // default-slot icon rather than the bare "+" mark, same artwork the
    // equip-slot boxes use. An item with no default slot set keeps the
    // plain "+" on purpose: it's a real, useful visual cue while scrolling
    // the bag that this item still needs one set. Full sizePx, not a
    // fraction of it — this is real illustrated artwork now, not a plain
    // glyph, so it should fill thumbButton the same way an actual item
    // photo does (the sibling `img` below, same width/height/objectFit)
    // instead of sitting small in the middle of it.
    const applyMissingImageFallback = () => {
      if (item.defaultSlot) {
        placeholderMark.style.display = "none";
        const fallback = QM.buildSlotIconRaster(item.defaultSlot, sizePx);
        Object.assign(fallback.style, { width: "100%", height: "100%", objectFit: "cover" });
        thumbButton.appendChild(fallback);
      }
    };

    if (QM._missingItemImageIds.has(item.id)) {
      // Already confirmed missing this session — skip the doomed request
      // (and its console 404) entirely rather than re-fetching on every
      // rebuild of this row (thumbnail size changes, list re-renders, etc).
      applyMissingImageFallback();
    } else {
      const img = document.createElement("img");
      img.alt = `${item.name} image`;
      // No loading="lazy": this element starts (and often stays, on a
      // no-match) display:none, which has no layout box — a lazy image can
      // never be "near the viewport" with no box at all, so the browser may
      // never actually fetch it, leaving the placeholder showing forever even
      // when a real match exists on disk. Fetch eagerly instead; the item
      // list is never long enough for that to matter.
      Object.assign(img.style, { width: "100%", height: "100%", objectFit: "cover", display: "none" });
      img.addEventListener("load", () => {
        placeholderMark.style.display = "none";
        thumbButton.style.border = "1px solid var(--border, rgba(128,128,128,0.3))";
        img.style.display = "block";
        cornerButton.style.display = onRemove ? "block" : "inline-flex";
      });
      img.addEventListener("error", (event) => {
        if (!event.qmRetryable) QM._missingItemImageIds.add(item.id);
        img.remove();
        applyMissingImageFallback();
      });
      QM.setImageSrc(img, QM.itemImageUrl(QM.state.chatId, QM_OWNER_ID, item.id));
      thumbButton.appendChild(img);
    }

    wrapper.append(thumbButton, fileInput, cornerButton);
    return wrapper;
  },

  // A bag card's [i]: a small popover with the image's filename and where it
  // comes from, plus Unlink when this item has a saved file. It loads the
  // details only when opened.
  _buildItemImageInfoBadge(item) {
    const wrapper = document.createElement("span");
    wrapper.className = "qm-overflow-wrap";
    Object.assign(wrapper.style, { position: "absolute", top: "-6px", right: "-6px", display: "none" });

    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "i";
    button.title = "Image file details";
    button.setAttribute("aria-label", "Image file details");
    Object.assign(button.style, {
      width: "14px",
      height: "14px",
      lineHeight: "12px",
      padding: "0",
      fontSize: "10px",
      fontWeight: "700",
      fontFamily: "Georgia, serif",
      borderRadius: "50%",
      cursor: "pointer",
      background: "var(--secondary, #3a3a3a)",
      color: "var(--secondary-foreground, #fff)",
      border: "1px solid var(--border, rgba(128,128,128,0.5))",
    });

    const panel = document.createElement("div");
    panel.className = "qm-overflow-menu";
    Object.assign(panel.style, {
      position: "absolute",
      top: "100%",
      right: "0",
      zIndex: "30",
      marginTop: "2px",
      flexDirection: "column",
      gap: "6px",
      width: "200px",
      padding: "8px",
      boxSizing: "border-box",
      borderRadius: "var(--radius, 4px)",
      border: "1px solid var(--border, rgba(128,128,128,0.4))",
      background: "var(--popover, var(--card, #1a1a1a))",
      boxShadow: "0 4px 12px rgba(0,0,0,0.25)",
      fontSize: "11px",
      textAlign: "left",
      cursor: "default",
    });
    // Clicks inside (Unlink) mustn't reach the document listener that closes it.
    panel.addEventListener("click", (event) => event.stopPropagation());

    const panelDefaults = { left: "auto", right: "0", top: "100%", bottom: "auto" };
    // Clamped again once the details load, since they're taller than "Loading…".
    const clamp = () => qmClampPopoverToContainer(panel, this.body, panelDefaults);
    button.addEventListener("click", (event) =>
      qmTogglePopover(wrapper, "qm-overflow-open", event, () => {
        clamp();
        this._fillItemImageDetails(panel, item.id, { onUnlink: qmClosePopover }).then(clamp);
      }),
    );

    wrapper.append(button, panel);
    return wrapper;
  },

  // Fills `box` with an item image's details: one line per qmItemImageDetailLines
  // entry, plus Unlink when this item has a saved file. `inline` is the item
  // editor's form, which hides the box when there's nothing to show.
  async _fillItemImageDetails(box, itemId, { inline = false, onUnlink } = {}) {
    const request = {};
    qmImageDetailRequests.set(box, request);
    if (!inline) box.replaceChildren(document.createTextNode("Loading…"));
    let info;
    try {
      info = await QM.state.itemImageInfo(itemId);
    } catch (error) {
      info = { error: error && error.message ? error.message : String(error) };
    }
    if (qmImageDetailRequests.get(box) !== request) return;

    const lines = info.error ? [] : qmItemImageDetailLines(info);
    const nodes = [];
    if (info.error) nodes.push(document.createTextNode(`Couldn't load image details: ${info.error}`));
    if (!info.error && lines.length === 0) nodes.push(document.createTextNode("No image file."));
    for (const line of lines) {
      const row = document.createElement("div");
      Object.assign(row.style, { overflowWrap: "anywhere" });
      const label = document.createElement("span");
      label.textContent = `${line.label}: `;
      label.style.color = "var(--muted-foreground, currentcolor)";
      const name = document.createElement("span");
      name.textContent = line.file;
      row.append(label, name);
      nodes.push(row);
    }
    if (info.savedFile) {
      const unlink = QM.button("Unlink", { bg: "transparent", border: true, fg: "inherit" });
      unlink.title = QM_UNLINK_IMAGE_HELP;
      Object.assign(unlink.style, {
        padding: "1px 8px",
        fontSize: "11px",
        alignSelf: inline ? "center" : "flex-start",
      });
      unlink.addEventListener("click", async () => {
        unlink.disabled = true;
        onUnlink?.();
        // On success the editor repaints this line; otherwise the button works again.
        const outcome = await QM.state.unlinkItemImage(itemId);
        if (!outcome?.ok) unlink.disabled = false;
      });
      nodes.push(unlink);
    }
    box.replaceChildren(...nodes);
    if (inline) box.style.display = lines.length > 0 || info.error ? "flex" : "none";
  },

  // The item editor's × on the image. Deleting the file reaches every item using
  // it, in any chat, so this says so first, and offers Unlink (this chat's item
  // only, file kept) when the item has a saved file.
  async _showItemImageRemoveChoice(box, itemId, onChanged) {
    const request = {};
    qmImageDetailRequests.set(box, request);
    box.style.display = "flex";
    box.replaceChildren(document.createTextNode("Loading…"));
    let info;
    try {
      info = await QM.state.itemImageInfo(itemId);
    } catch (error) {
      info = { error: error && error.message ? error.message : String(error) };
    }
    if (qmImageDetailRequests.get(box) !== request) return;

    const hide = () => qmHideItemImageRemoveChoice(box);
    const message = document.createElement("div");
    Object.assign(message.style, { overflowWrap: "anywhere" });
    const buttons = document.createElement("div");
    Object.assign(buttons.style, { display: "flex", gap: "6px", flexWrap: "wrap" });
    const act = (label, danger, run) => {
      const button = QM.button(label, danger ? { bg: QM_COLOR_DANGER, fg: QM_COLOR_DANGER_FG } : { border: true });
      button.style.padding = "2px 8px";
      button.addEventListener("click", async () => {
        hide();
        await run();
        onChanged?.();
      });
      buttons.appendChild(button);
    };

    if (info.error) {
      message.textContent = `Couldn't load image details: ${info.error}`;
    } else if (info.deletable) {
      message.textContent = `Delete ${info.file}? This deletes the file. Every item using it, in any chat, loses its image.`;
      if (info.savedFile) message.textContent += " To remove it from just this item and keep the file, use Unlink.";
      act("Delete file", true, () => QM.state.deleteItemImage(itemId));
    } else if (info.file) {
      message.textContent = `${info.file} is from an image pack and can't be deleted here.`;
    } else {
      message.textContent = "This item's saved image file is missing.";
    }
    if (info.savedFile) act("Unlink", false, () => QM.state.unlinkItemImage(itemId));
    const cancel = QM.button("Cancel", { bg: "transparent", border: true, fg: "inherit" });
    cancel.style.padding = "2px 8px";
    cancel.addEventListener("click", hide);
    buttons.appendChild(cancel);
    box.replaceChildren(message, buttons);
  },

  // Read-only display card, same rhythm as the item card: full-height
  // portrait on the left, everything else stacked to the right. No slot/
  // stored-at line here — outfits don't have either — so the description
  // gets the extra room instead, scrollable rather than a single clamped
  // preview, so a long description is still fully readable without opening
  // the editor. Name/description editing and the portrait upload moved into
  // _openOutfitEditor's modal, opened via [Edit]; "Update" (resnapshotting
  // from whatever's currently equipped) sits directly on the card between
  // Edit and Equip instead, since it acts on live equip state rather than
  // editing a stored field. Delete stays directly on the card like it does
  // on an item card. The currently-equipped outfit
  // (QM.state.activeOutfit) gets a success-colored border/glow
  // instead of the theme accent, echoing the Add Item form's own "borrow a
  // semantic color instead of a new shape" approach to standing out from
  // its neighbors.
  _buildOutfitRow(outfit) {
    const equipped = QM.state.activeOutfit() === outfit;
    const hidden = outfit.hidden === true;
    const thumbnailPx = QM_THUMBNAIL_SIZES[this.thumbnailSize];
    const row = document.createElement("li");
    Object.assign(row.style, {
      display: "flex",
      gap: "8px",
      alignItems: "stretch",
      position: "relative",
      ...QM_ITEM_CARD_FRAME_STYLE,
      ...(hidden ? QM_HIDDEN_CARD_FRAME_STYLE : {}),
      ...(equipped
        ? {
            border: `2px solid ${QM_COLOR_SUCCESS}`,
            boxShadow: `0 0 8px color-mix(in srgb, ${QM_COLOR_SUCCESS} 45%, transparent)`,
          }
        : {}),
    });
    for (const corner of ["top left", "top right", "bottom left", "bottom right"]) {
      row.appendChild(qmBuildCardCornerDot(corner));
    }

    const portraitControl = this._buildOutfitPortraitControl(outfit, thumbnailPx);

    const detailsColumn = document.createElement("div");
    Object.assign(detailsColumn.style, {
      display: "flex",
      flexDirection: "column",
      justifyContent: "space-between",
      gap: "4px",
      flex: "1",
      minWidth: "0",
    });

    const nameLine = document.createElement("div");
    Object.assign(nameLine.style, { display: "flex", alignItems: "center", gap: "6px" });
    const nameLabel = qmBuildCardName(outfit.name);
    const nameSpacer = document.createElement("span");
    nameSpacer.style.flex = "1";
    nameLine.appendChild(nameSpacer);
    if (hidden) {
      nameLabel.style.color = "var(--muted-foreground, currentcolor)";
      nameLine.appendChild(qmBuildCardBadge("Hidden", "var(--muted-foreground, currentcolor)"));
    }
    if (equipped) nameLine.appendChild(qmBuildCardBadge("Equipped", QM_COLOR_SUCCESS));

    // [Hidden?] [Equipped?] [⋯] [Equip], then the name on its own row so a
    // long one isn't cut short by the buttons. Hide/Edit/Update/Delete are in
    // the overflow menu.
    const deleteOutfit = () => this._confirmDelete(outfit.name, () => QM.state.deleteOutfit(outfit.id));
    const overflowMenu = this._buildCardOverflowMenu([
      {
        label: hidden ? "Show outfit" : "Hide outfit",
        onClick: () => QM.state.setOutfitHidden(outfit.id, !hidden),
      },
      { label: "Edit", onClick: () => this._openOutfitEditor(outfit) },
      { label: "Add to kit…", onClick: () => this._openAddToKit({ outfitIds: [outfit.id] }) },
      {
        label: "Update",
        onClick: () => QM.state.updateOutfit(outfit.id, { resnapshot: true }),
      },
      { label: "Delete", danger: true, onClick: deleteOutfit },
    ]);
    nameLine.appendChild(overflowMenu);
    const equipButton = QM.button("Equip");
    equipButton.disabled = equipped;
    equipButton.style.opacity = equipped ? "0.5" : "1";
    equipButton.addEventListener("click", () => QM.state.equipOutfit(outfit.id));
    nameLine.appendChild(equipButton);
    if (this.quickDelete) nameLine.appendChild(this._buildQuickDeleteButton(deleteOutfit));

    const descriptionRow = document.createElement("div");
    descriptionRow.className = "qm-card-desc-row";
    const descriptionPreview = document.createElement("span");
    descriptionPreview.className = "qm-desc-scroll";
    descriptionPreview.textContent = outfit.description || "No description";
    Object.assign(descriptionPreview.style, {
      display: "block",
      fontSize: "11px",
      lineHeight: `${QM_DESC_LINE_HEIGHT_PX}px`,
      maxHeight: `${QM_CARD_DESC_MAX_HEIGHT_PX}px`,
      overflowY: "auto",
      whiteSpace: "normal",
      wordBreak: "break-word",
      color: "var(--muted-foreground, currentcolor)",
      fontStyle: outfit.description ? "normal" : "italic",
    });
    descriptionRow.appendChild(descriptionPreview);

    detailsColumn.append(nameLine, nameLabel, descriptionRow);
    row.append(portraitControl, detailsColumn);
    return row;
  },

  // Lives inside the Add Item modal (_openAddItemModal) now, not inline in
  // the Bag column — the modal's own panel already carries the success-
  // colored frame (matching _openSaveOutfitModal's), so this form doesn't
  // need a frame of its own. No image control — there's no item id yet to
  // attach an uploaded image to until after creation. `onAdded` fires after
  // a successful add, once fields are reset — the modal uses it to close
  // itself.
  _buildAddItemForm(onAdded) {
    const form = document.createElement("form");
    Object.assign(form.style, {
      display: "flex",
      flexDirection: "column",
      gap: "6px",
    });

    const nameLine = document.createElement("div");
    Object.assign(nameLine.style, { display: "flex", gap: "6px" });

    const nameInput = QM.smallInput("input");
    nameInput.type = "text";
    nameInput.placeholder = "Item name";
    nameInput.required = true;
    nameInput.style.flex = "1";

    const quantityInput = QM.smallInput("input");
    quantityInput.type = "number";
    quantityInput.min = "1";
    quantityInput.value = "1";
    quantityInput.style.width = "56px";

    nameLine.append(nameInput, quantityInput);

    const slotLine = document.createElement("div");
    Object.assign(slotLine.style, { display: "flex", alignItems: "center", gap: "6px" });

    // Not QM.defaultSlotSelect — that helper writes straight to
    // QM.state.updateItem(item.id, ...) on change, but this item doesn't
    // exist yet. Same population rule (hidden-group slots dropped), read
    // once at submit time instead.
    const slotSelect = QM.smallInput("select");
    slotSelect.style.flex = "1";
    const noneOption = document.createElement("option");
    noneOption.value = "";
    noneOption.textContent = "Select default slot";
    slotSelect.appendChild(noneOption);
    for (const slot of QM_EQUIP_SLOTS) {
      if (!QM.state.slotVisible(slot)) continue;
      const option = document.createElement("option");
      option.value = slot;
      option.textContent = QM_SLOT_LABELS[slot];
      slotSelect.appendChild(option);
    }

    const storedLabel = document.createElement("span");
    storedLabel.textContent = "Stored at:";
    Object.assign(storedLabel.style, {
      fontSize: "11px",
      color: "var(--muted-foreground, currentcolor)",
      whiteSpace: "nowrap",
    });
    const storedInput = QM.smallInput("input");
    storedInput.type = "text";
    storedInput.placeholder = "bag";
    storedInput.style.flex = "1";

    slotLine.append(QM.hostControl(slotSelect, "Default slot"), storedLabel, storedInput);

    const descriptionInput = QM.smallInput("input");
    descriptionInput.type = "text";
    descriptionInput.placeholder = "Description (optional)";
    descriptionInput.style.width = "100%";
    descriptionInput.style.boxSizing = "border-box";

    // Footer lives inside the <form> (so Enter in a text field and clicking
    // "Add Item" both submit the same way) but is visually its own row —
    // Cancel is a plain type="button" so it can never accidentally submit.
    const footer = document.createElement("div");
    Object.assign(footer.style, { display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "4px" });
    const cancelButton = QM.button("Cancel", { border: true, bg: "transparent", fg: "inherit" });
    cancelButton.type = "button";
    cancelButton.addEventListener("click", () => this._closeAddItemModal());
    const addButton = QM.button("Add item", { bg: QM_COLOR_SUCCESS, fg: QM_COLOR_SUCCESS_FG });
    addButton.type = "submit";
    footer.append(cancelButton, addButton);

    form.append(nameLine, slotLine, descriptionInput, footer);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const name = nameInput.value.trim();
      if (!name) return;
      addButton.disabled = true;
      const stored = storedInput.value.trim();
      await QM.state.addItem({
        name,
        quantity: quantityInput.value,
        description: descriptionInput.value,
        defaultSlot: slotSelect.value || null,
        location: stored ? `stored:${stored}` : "bag",
      });
      addButton.disabled = false;
      nameInput.value = "";
      quantityInput.value = "1";
      descriptionInput.value = "";
      slotSelect.value = "";
      storedInput.value = "";
      onAdded?.();
    });

    return form;
  },

  // Sits between the Add Item form and the item list, so it visually
  // separates the two the way the request asked. Name/Slot is a toggle
  // (mutually exclusive, like Thumbnail Size's S/M/L group), not a
  // checkbox — a search only ever matches one field at a time. Clicking an
  // equip slot box (_buildOverlaySlotBox) sets bagSearchMode to "slot" and
  // the query to that slot's own label, so the Bag immediately shows
  // exactly what could fill it — _applyBagSearch (called every _paint, not
  // just here) is what keeps this row's own DOM in sync with that, since
  // the row itself is built once and cached like the Thumbnail Size row is.
  // Three-way split of the Bag list, checked every paint via
  // _applyBagTabs (called from _applyBagSearch's own call sites, since the
  // two rows always need to redraw together) so the active tab's styling
  // and the item counts beside each label stay live.
  _buildBagTabRow() {
    const row = document.createElement("div");
    Object.assign(row.style, { display: "flex", gap: "4px", marginBottom: "8px" });

    this.bagTabButtons = {};
    for (const { key, label } of QM_BAG_TABS) {
      const button = QM.button(label);
      Object.assign(button.style, { flex: "1", padding: "2px 6px", fontSize: "11px" });
      button.addEventListener("click", () => {
        if (this.bagTab === key) return;
        this.bagTab = key;
        this._applyBagTabs();
        this.listContainer.replaceChildren(this._buildItemList());
      });
      this.bagTabButtons[key] = button;
      row.appendChild(button);
    }
    this._applyBagTabs();
    return row;
  },

  _applyBagTabs() {
    if (!this.bagTabButtons) return;
    const items = QM.state.bagItems();
    for (const { key, label } of QM_BAG_TABS) {
      const button = this.bagTabButtons[key];
      if (!button) continue;
      const count = items.filter((item) => qmItemMatchesBagTab(item, key, QM.state.hiddenOnlyInHiddenTab)).length;
      button.textContent = `${label} (${count})`;
      const active = this.bagTab === key;
      button.style.background = active ? "var(--primary, #444)" : "var(--secondary, transparent)";
      button.style.color = active ? "var(--primary-foreground, #fff)" : "var(--secondary-foreground, inherit)";
      button.style.border = active ? "none" : "1px solid var(--border, rgba(0,0,0,0.2))";
    }
  },

  _buildBagSearchRow() {
    const row = document.createElement("div");
    Object.assign(row.style, { display: "flex", alignItems: "center", gap: "6px", marginBottom: "8px" });

    const searchInput = QM.smallInput("input");
    searchInput.type = "text";
    searchInput.placeholder = "Search...";
    searchInput.value = this.bagSearchQuery;
    searchInput.style.flex = "1";
    searchInput.addEventListener("input", () => {
      this.bagSearchQuery = searchInput.value;
      this.listContainer.replaceChildren(this._buildItemList());
    });
    this.bagSearchInput = searchInput;
    row.appendChild(searchInput);

    this.bagSearchModeButtons = {};
    for (const mode of ["name", "slot"]) {
      const button = QM.button(mode === "name" ? "Name" : "Slot");
      button.style.padding = "2px 10px";
      button.addEventListener("click", () => {
        if (this.bagSearchMode === mode) return;
        this.bagSearchMode = mode;
        this._applyBagSearch();
        this.listContainer.replaceChildren(this._buildItemList());
      });
      this.bagSearchModeButtons[mode] = button;
      row.appendChild(button);
    }

    const addItemButton = QM.button("+ Add item", { bg: QM_COLOR_SUCCESS, fg: QM_COLOR_SUCCESS_FG });
    addItemButton.addEventListener("click", () => this._openAddItemModal());
    row.appendChild(addItemButton);

    this._applyBagSearch();
    return row;
  },

  _applyBagSearch() {
    if (this.bagSearchInput && this.bagSearchInput.value !== this.bagSearchQuery) {
      this.bagSearchInput.value = this.bagSearchQuery;
    }
    for (const [mode, button] of Object.entries(this.bagSearchModeButtons || {})) {
      const active = mode === this.bagSearchMode;
      button.style.background = active ? "var(--primary, #444)" : "var(--secondary, transparent)";
      button.style.color = active ? "var(--primary-foreground, #fff)" : "var(--secondary-foreground, inherit)";
      button.style.border = active ? "none" : "1px solid var(--border, rgba(0,0,0,0.2))";
    }
  },

  // A bordered, clickable header for these three columns that both shows a
  // live count and toggles that column's body collapsed/expanded — the two
  // things the request asked for landed on the same element rather than two
  // separate ones, since a header that already has to repaint its count
  // every frame is the natural place to also reflect collapsed state.
  // `bodyEl` is whatever sits below the header for that column;
  // hiding/showing it is the entire collapse mechanism, no separate wrapper
  // needed.
  _buildSectionHeader(columnKey, baseLabel, bodyEl, columnEl) {
    this.sectionBodies = this.sectionBodies || {};
    this.sectionBodies[columnKey] = bodyEl;

    const header = document.createElement("button");
    header.type = "button";
    Object.assign(header.style, {
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      gap: "6px",
      width: "100%",
      padding: "6px 8px",
      marginBottom: "6px",
      boxSizing: "border-box",
      border: "1px solid var(--primary, #444)",
      borderRadius: "var(--radius, 4px)",
      background: "color-mix(in srgb, var(--primary, #444) 12%, transparent)",
      color: "inherit",
      cursor: "pointer",
      fontSize: "12px",
      fontWeight: "600",
      textTransform: "uppercase",
      letterSpacing: "0.04em",
    });
    const text = document.createElement("span");
    const chevron = document.createElement("span");
    chevron.setAttribute("aria-hidden", "true");
    header.append(text, chevron);
    header.addEventListener("click", () => this._toggleColumnCollapsed(columnKey));

    this.sectionHeaders = this.sectionHeaders || {};
    this.sectionHeaders[columnKey] = { baseLabel, textEl: text, chevronEl: chevron, headerEl: header, columnEl };
    return header;
  },

  // Collapsing a column shrinks the dock's own window width by exactly what
  // that column used to occupy, instead of leaving the window alone and
  // letting the other columns' flex stretch to absorb the reclaimed space
  // -- per explicit feedback, the point is a narrower UI, not a wider
  // Equipped column. Measuring the column's actual rendered width (rather
  // than computing a share of the flex ratios) keeps this correct
  // regardless of the window's current size or zoom factor; the exact
  // pixel amount removed on collapse is stored so expanding hands back
  // precisely that much rather than guessing.
  //
  // Whether to shrink the window at all is decided from the width the dock
  // would have AFTER that shrink, not its current pre-collapse width --
  // otherwise a collapse that (once the shrink actually lands) still needs
  // stacked/mobile-style layout would pointlessly shrink the window for a
  // column that, in stacked mode, doesn't need its width reclaimed at all
  // (a collapsed column there just hides its content at full width). This
  // same prediction also naturally covers "already stacked before this
  // click": a column's rendered width IS the full body width in stacked
  // layout, so subtracting it back out always lands far below the stack
  // threshold, correctly skipping the resize without a separate check.
  //
  // this.bodyWidth is otherwise only updated later by the async
  // ResizeObserver (observeBodyWidth), once the browser actually reflows
  // after resizeBy changes the window's geometry -- updating it here too
  // (by whatever resizeBy actually applied, which can be less than
  // requested if window-size clamping kicked in) keeps the very next
  // _applySectionHeaders call, a few lines down, already consistent with
  // reality instead of quietly relying on a stale width until the real
  // observer catches up moments later.
  //
  // Expanding always hands back whatever was taken regardless of the
  // resulting stacked state -- otherwise, if some OTHER column's collapse
  // had already pushed the layout into stacked mode, this column's own
  // expand would silently skip restoring its share of the window width,
  // leaving the dock stuck narrow even after every column shows itself
  // expanded again.
  _toggleColumnCollapsed(columnKey) {
    const collapsing = !this.columnCollapsed[columnKey];
    const refs = this.sectionHeaders && this.sectionHeaders[columnKey];
    this.columnCollapsed[columnKey] = collapsing;
    if (collapsing) {
      const measured = refs && refs.columnEl ? refs.columnEl.getBoundingClientRect().width : 0;
      const delta = Math.max(0, measured - QM_COLUMN_COLLAPSED_WIDTH);
      const stackedAfterShrink = this.bodyWidth - delta < this._columnsStackThreshold() * this._zoomFactor();
      if (refs && refs.columnEl && !stackedAfterShrink) {
        this.columnCollapseDelta[columnKey] = delta;
        const widthBefore = this.geometry?.width;
        this.resizeBy(-delta, 0);
        const applied = widthBefore != null && this.geometry ? widthBefore - this.geometry.width : delta;
        this.bodyWidth = Math.max(0, this.bodyWidth - applied);
      } else {
        this.columnCollapseDelta[columnKey] = 0;
      }
    } else {
      const delta = this.columnCollapseDelta[columnKey] || 0;
      this.columnCollapseDelta[columnKey] = 0;
      if (refs && refs.columnEl && delta > 0) {
        const widthBefore = this.geometry?.width;
        this.resizeBy(delta, 0);
        const applied = widthBefore != null && this.geometry ? this.geometry.width - widthBefore : delta;
        this.bodyWidth += applied;
      }
    }
    qmWriteColumnCollapsed(this.columnCollapsed);
    this._applySectionHeaders();
  },

  // Called once at mount, again on every _paint (counts change on essentially
  // every state mutation), and again whenever the body width changes
  // (_applyResponsiveLayout) or a column's collapse state flips
  // (_toggleColumnCollapsed). Also owns the row/stacked flexDirection call
  // for the whole columns container -- previously _applyResponsiveLayout
  // decided that on its own with a flat threshold while this function
  // separately decided each column's own narrow-strip styling with the same
  // flat threshold; consolidating into one place means there's exactly one
  // definition of "stacked" (the collapse-aware one in _isColumnsStacked)
  // instead of two that could disagree. Collapsing narrows the actual
  // COLUMN width — not just hiding its content inside a column that stays
  // full width — so the dock's own window shrinks to match (see
  // _toggleColumnCollapsed), matching a real sidebar-collapse rather than a
  // cosmetic content toggle. That narrow-strip + sideways-label treatment
  // only makes sense in the side-by-side (row) layout; when the dock is
  // narrow enough to stack the columns (column layout), there's no
  // horizontal neighbor to hand the space to, so a collapsed column there
  // just hides its content at full width instead.
  _applySectionHeaders() {
    const stacked = this._isColumnsStacked();
    if (this.columns) this.columns.style.flexDirection = stacked ? "column" : "row";
    for (const key of QM_COLUMN_KEYS) {
      const refs = this.sectionHeaders && this.sectionHeaders[key];
      const body = this.sectionBodies && this.sectionBodies[key];
      const collapsed = Boolean(this.columnCollapsed[key]);
      const narrow = collapsed && !stacked;
      if (body) body.style.display = collapsed ? "none" : "";
      if (!refs) continue;
      const count =
        key === "outfits" ? QM.state.sortedOutfits().length : key === "bag" ? QM.state.bagItems().length : null;
      refs.textEl.textContent = count === null ? refs.baseLabel : `${refs.baseLabel} (${count})`;
      refs.chevronEl.textContent = collapsed ? "▸" : "▾";
      if (refs.columnEl) {
        Object.assign(
          refs.columnEl.style,
          narrow
            ? { flex: `0 0 ${QM_COLUMN_COLLAPSED_WIDTH}px`, width: `${QM_COLUMN_COLLAPSED_WIDTH}px` }
            : { flex: QM_COLUMN_EXPANDED_FLEX[key], width: "100%" },
        );
      }
      if (refs.headerEl) {
        Object.assign(
          refs.headerEl.style,
          narrow
            ? { flexDirection: "column", height: "200px", padding: "8px 4px" }
            : { flexDirection: "row", height: "auto", padding: "6px 8px" },
        );
      }
      Object.assign(
        refs.textEl.style,
        narrow ? { writingMode: "vertical-rl", textOrientation: "mixed" } : { writingMode: "horizontal-tb" },
      );
    }
  },

  _buildItemList() {
    const list = document.createElement("ul");
    Object.assign(list.style, {
      listStyle: "none",
      margin: "0",
      padding: "0",
      display: "flex",
      flexDirection: "column",
      gap: "6px",
    });

    const query = this.bagSearchQuery.trim().toLowerCase();
    // A slot-driven search (the equip-slot quick-fill shortcut) means "what
    // could fill this slot" -- that has to reach every wearable regardless
    // of tab, including ones currently stashed, or a stashed item becomes
    // impossible to equip via this picker at all. Bypass the tab split for
    // it; an ordinary name search still respects whichever tab is active.
    const slotSearchActive = this.bagSearchMode === "slot" && query;
    let items = slotSearchActive
      ? QM.state.bagItems()
      : QM.state.bagItems().filter((item) => qmItemMatchesBagTab(item, this.bagTab, QM.state.hiddenOnlyInHiddenTab));
    if (query) {
      items = items.filter((item) => {
        if (this.bagSearchMode === "slot") {
          const label = item.defaultSlot ? QM_SLOT_LABELS[item.defaultSlot].toLowerCase() : "";
          return label.includes(query);
        }
        return item.name.toLowerCase().includes(query);
      });
    }
    if (items.length === 0) {
      const emptyLabel =
        {
          wearables: "No wearables.",
          stored: "Nothing stored.",
          hidden: "No hidden items.",
        }[this.bagTab] ?? "No items.";
      const empty = QM.textNode(query ? "No matching items." : emptyLabel);
      empty.style.color = "var(--muted-foreground, currentcolor)";
      empty.style.margin = "0";
      list.appendChild(empty);
      return list;
    }

    for (const item of items) {
      list.appendChild(this._buildItemRow(item));
    }
    return list;
  },

  // Read-only display card — name/slot/description/stored-at are no longer
  // inline-editable here (see _openItemEditor's own comment for where that
  // moved). Only quantity stays directly on the card, per the request: it's
  // the one field someone adjusts constantly during play (used a charge,
  // picked up another), while the rest are set-once-and-rarely-touched.
  // Layout: [★ ... qty] [⋯] [Equip] / name / slot+stored (only when either
  // carries real info, see below) / description, full width.
  _buildItemRow(item) {
    const thumbnailPx = QM_THUMBNAIL_SIZES[this.thumbnailSize];
    const hidden = item.hidden === true;
    const row = document.createElement("li");
    Object.assign(row.style, {
      display: "flex",
      gap: "8px",
      alignItems: "stretch",
      position: "relative",
      ...QM_ITEM_CARD_FRAME_STYLE,
      ...(hidden ? QM_HIDDEN_CARD_FRAME_STYLE : {}),
    });
    for (const corner of ["top left", "top right", "bottom left", "bottom right"]) {
      row.appendChild(qmBuildCardCornerDot(corner));
    }

    const imageControl = this._buildItemImageControl(item, thumbnailPx);

    const detailsColumn = document.createElement("div");
    Object.assign(detailsColumn.style, {
      display: "flex",
      flexDirection: "column",
      justifyContent: "space-between",
      gap: "4px",
      flex: "1",
      minWidth: "0",
    });

    const nameLine = document.createElement("div");
    Object.assign(nameLine.style, { display: "flex", alignItems: "center", gap: "6px" });
    const nameLabel = qmBuildCardName(item.name);
    const nameSpacer = document.createElement("span");
    nameSpacer.style.flex = "1";

    // Same up/down adjustment as before (a plain number input's native
    // spinner) — the one field that stays directly editable on the card.
    const quantityInput = QM.smallInput("input");
    quantityInput.type = "number";
    // 0 is a legitimate quantity now ("used up but still tracked" — the same
    // rule the tracker agent follows), so this no longer floors at 1 the way
    // a brand-new item's starting quantity still does.
    quantityInput.min = "0";
    quantityInput.value = String(item.quantity);
    // Matches the "⋯" button's own width beside it -- it'll rarely hold a
    // number wide enough to need more room than that.
    quantityInput.style.width = "32px";
    quantityInput.addEventListener("change", () => QM.state.updateItem(item.id, { quantity: quantityInput.value }));

    // Favorited items sort to the top of the Bag (QM.state.bagItems' own
    // sort) -- this is just the toggle. Outline vs filled star, same "⋯"
    // icon-button idiom used elsewhere on the card.
    const favoriteButton = QM.button(item.favorite ? "★" : "☆", {
      bg: "transparent",
      fg: item.favorite ? "#eab308" : "inherit",
    });
    Object.assign(favoriteButton.style, { width: "20px", padding: "0", flexShrink: "0", fontSize: "14px" });
    favoriteButton.title = item.favorite ? "Remove from favorites" : "Add to favorites";
    favoriteButton.addEventListener("click", () => QM.state.updateItem(item.id, { favorite: !item.favorite }));

    nameLine.append(favoriteButton, nameSpacer);
    if (hidden) {
      nameLabel.style.color = "var(--muted-foreground, currentcolor)";
      nameLine.appendChild(qmBuildCardBadge("Hidden", "var(--muted-foreground, currentcolor)"));
    }
    nameLine.appendChild(quantityInput);

    // [⋯] [Equip] -- Hide/Edit/Delete collapsed into the overflow menu, Equip
    // promoted up here so the description below (no more actionColumn
    // beside it) gets the full card width.
    const deleteItem = () => this._confirmDelete(item.name, () => QM.state.deleteItem(item.id));
    const overflowMenu = this._buildCardOverflowMenu([
      { label: hidden ? "Show item" : "Hide item", onClick: () => QM.state.setItemHidden(item.id, !hidden) },
      { label: "Edit", onClick: () => this._openItemEditor(item) },
      { label: "Add to kit…", onClick: () => this._openAddToKit({ itemIds: [item.id] }) },
      { label: "Delete", danger: true, onClick: deleteItem },
    ]);
    nameLine.appendChild(overflowMenu);
    const equipButton = QM.button("Equip");
    // A stored defaultSlot can still point at a slot whose group has since
    // been hidden (the editor's slot picker just won't offer it as an
    // option anymore) — block the shortcut button too, or it'd be the one
    // way left to equip into a slot a toggle is supposed to disable.
    const canEquip = Boolean(item.defaultSlot) && QM.state.slotVisible(item.defaultSlot);
    equipButton.disabled = !canEquip;
    equipButton.style.opacity = canEquip ? "1" : "0.5";
    equipButton.addEventListener("click", () => {
      if (canEquip) QM.state.updateItem(item.id, { location: `equipped:${item.defaultSlot}` });
    });
    nameLine.appendChild(equipButton);
    if (this.quickDelete) nameLine.appendChild(this._buildQuickDeleteButton(deleteItem));

    // Slot/stored-at info only takes a row at all when it actually carries
    // information -- "Default Slot" (no slot set) and "Stored at: Bag"
    // (plain bag, not a named stash) are both the common case and pure
    // noise, so that row is entirely omitted for them; detailsColumn's
    // justify-content:space-between then hands the reclaimed height to the
    // description below instead.
    const detailRows = [nameLine, nameLabel];
    const storedText = item.location.startsWith("stored:") ? item.location.slice("stored:".length) : null;
    if (item.defaultSlot || storedText) {
      const slotLine = document.createElement("div");
      Object.assign(slotLine.style, { display: "flex", alignItems: "center", gap: "6px", fontSize: "11px" });
      if (item.defaultSlot) {
        const slotLabel = document.createElement("span");
        slotLabel.textContent = QM_SLOT_LABELS[item.defaultSlot];
        Object.assign(slotLabel.style, {
          flex: "1",
          minWidth: "0",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        });
        slotLine.appendChild(slotLabel);
      }
      if (storedText) {
        const storedLabel = document.createElement("span");
        storedLabel.textContent = `Stored at: ${storedText}`;
        Object.assign(storedLabel.style, { color: "var(--muted-foreground, currentcolor)", whiteSpace: "nowrap" });
        slotLine.appendChild(storedLabel);
      }
      detailRows.push(slotLine);
    }

    const descriptionLine = document.createElement("div");
    descriptionLine.className = "qm-card-desc-row";
    const descriptionPreview = document.createElement("span");
    descriptionPreview.className = "qm-desc-scroll";
    descriptionPreview.textContent = item.description || "No description";
    Object.assign(descriptionPreview.style, {
      display: "block",
      fontSize: "11px",
      lineHeight: `${QM_DESC_LINE_HEIGHT_PX}px`,
      maxHeight: `${QM_CARD_DESC_MAX_HEIGHT_PX}px`,
      overflowY: "auto",
      whiteSpace: "normal",
      wordBreak: "break-word",
      color: "var(--muted-foreground, currentcolor)",
      fontStyle: item.description ? "normal" : "italic",
    });
    if (item.descriptionLocked) {
      // Set in the item editor: the agent can't change this description.
      const lockIcon = qmBuildSmallIcon(QM_LOCK_ICON_MARKUP, 11);
      lockIcon.style.marginTop = "1px";
      lockIcon.style.color = "var(--muted-foreground, currentcolor)";
      lockIcon.removeAttribute("aria-hidden");
      lockIcon.setAttribute("role", "img");
      lockIcon.setAttribute("aria-label", "Description locked");
      Object.assign(descriptionLine.style, { display: "flex", gap: "4px", alignItems: "flex-start" });
      descriptionPreview.style.flex = "1";
      descriptionPreview.style.minWidth = "0";
      descriptionLine.appendChild(lockIcon);
    }
    descriptionLine.appendChild(descriptionPreview);
    detailRows.push(descriptionLine);

    detailsColumn.append(...detailRows);
    row.append(imageControl, detailsColumn);
    return row;
  },

  async _confirmDelete(name, run) {
    if (await hostConfirm({ message: `Delete "${name}"? This can't be undone.`, tone: "destructive" })) run();
  },

  // The card's own Delete shortcut when Settings → Display → Quick delete is
  // on; onDelete still asks for confirmation (_confirmDelete).
  _buildQuickDeleteButton(onDelete) {
    const button = QM.button("", { bg: "transparent", fg: QM_COLOR_DANGER, border: true });
    Object.assign(button.style, {
      width: "24px",
      padding: "2px 0",
      flexShrink: "0",
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
    });
    button.title = "Delete";
    button.setAttribute("aria-label", "Delete");
    button.appendChild(qmBuildSmallIcon(QM_TRASH_ICON_MARKUP, 14));
    button.addEventListener("click", onDelete);
    return button;
  },

  // The shell of every dialog over the dock: the two editors, Save Current
  // Outfit and Add Item below, Build Wardrobe (11-wardrobe.js), the image
  // dialog (12-image-gen.js) and Generate missing images
  // (14-missing-images.js). On an Engine with a Modal (2.5.1 and later) it is
  // that Modal, `width` being its width class (openHostModal). Otherwise it
  // is the dock's own: a dimmed backdrop over the dock, mounted in
  // `this.root` so it goes when the dock does, around a panel `panelWidth`
  // wide with a `border` frame. Either way its close button, Escape and a
  // press outside it call `onClose`, and that press never closes the dock
  // (the dock's own backdrop is inside the dock; qmInEngineLayer covers the
  // Modal). The dock's own listens for Escape on `document`, since its
  // backdrop is never focused, and Escape in an Engine picker or confirm on
  // top closes only that. Returns what to remove() it with.
  _openDialog({ title, children, onClose, width, panelWidth, border = "var(--border, rgba(128,128,128,0.3))" }) {
    const content = document.createElement("div");
    Object.assign(content.style, {
      display: "flex",
      flexDirection: "column",
      gap: "8px",
      fontFamily: "system-ui, sans-serif",
      fontSize: "13px",
    });
    content.append(...children);
    const closeModal = openHostModal({ title, onClose, width }, content);
    if (closeModal) return { remove: closeModal };

    const backdrop = document.createElement("div");
    Object.assign(backdrop.style, {
      position: "absolute",
      inset: "0",
      background: "rgba(0, 0, 0, 0.55)",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      padding: "16px",
      boxSizing: "border-box",
      zIndex: "30",
    });
    backdrop.addEventListener("pointerdown", (event) => {
      if (event.target === backdrop) onClose();
    });

    const panel = document.createElement("div");
    Object.assign(panel.style, {
      background: "var(--card, #1c1c1c)",
      border: `1px solid ${border}`,
      borderRadius: "var(--radius, 6px)",
      padding: "12px",
      width: `min(${panelWidth}, 100%)`,
      maxHeight: "100%",
      overflowY: "auto",
      boxSizing: "border-box",
      boxShadow: "0 8px 24px rgba(0, 0, 0, 0.45)",
      display: "flex",
      flexDirection: "column",
      gap: "8px",
    });
    panel.addEventListener("pointerdown", (event) => event.stopPropagation());

    const header = document.createElement("div");
    Object.assign(header.style, { display: "flex", alignItems: "center", justifyContent: "space-between" });
    const heading = document.createElement("strong");
    heading.textContent = title;
    heading.style.fontSize = "13px";
    const closeButton = QM.button("×", { bg: "transparent", border: true, fg: "inherit" });
    closeButton.style.padding = "0 6px";
    closeButton.addEventListener("click", onClose);
    header.append(heading, closeButton);

    panel.append(header, ...children);
    backdrop.appendChild(panel);
    (this.root || this.body).appendChild(backdrop);
    const onKeyDown = (event) => {
      if (event.key === "Escape" && !qmInEngineLayer(event.target)) onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return {
      remove() {
        backdrop.remove();
        document.removeEventListener("keydown", onKeyDown);
      },
    };
  },

  // Every field that used to be inline-editable directly on the card
  // (name, description, stored-at, default slot) except quantity now lives
  // here instead — opened via the card's own [Edit] button. Each field
  // still auto-applies on change/blur exactly like it did on the card
  // (QM.defaultSlotSelect and QM.descriptionTextarea already wire their own
  // onChange straight to QM.state.updateItem), so this is a relocation of
  // existing controls into a focused view, not a new save/cancel flow — no
  // "Save" button, just a close affordance once you're done (_openDialog).
  _openItemEditor(item) {
    this._closeItemEditor();
    // `item` is the snapshot this editor opened with; the image parts follow
    // the live item, so an upload, Unlink, delete or rename shows straight away.
    const liveItem = () => QM.state.items?.find((candidate) => candidate.id === item.id) ?? item;
    const imageRow = document.createElement("div");
    Object.assign(imageRow.style, { display: "flex", justifyContent: "center" });
    const removeChoice = document.createElement("div");
    Object.assign(removeChoice.style, {
      display: "none",
      flexDirection: "column",
      gap: "6px",
      padding: "8px",
      fontSize: "11px",
      borderRadius: "var(--radius, 4px)",
      border: `1px solid ${QM_COLOR_DANGER}`,
    });
    const imageFileLine = document.createElement("div");
    Object.assign(imageFileLine.style, {
      display: "none",
      alignItems: "center",
      justifyContent: "space-between",
      gap: "6px",
      marginTop: "-4px",
      fontSize: "11px",
    });
    // Any repaint also closes an open Delete/Unlink choice (and drops its pending
    // load), since the file it names may no longer be the one the item shows.
    const paintImage = () => {
      qmHideItemImageRemoveChoice(removeChoice);
      imageRow.replaceChildren(
        this._buildItemImageControl(liveItem(), 96, {
          onRemove: () => this._showItemImageRemoveChoice(removeChoice, item.id, paintImage),
        }),
      );
      this._fillItemImageDetails(imageFileLine, item.id, { inline: true });
    };
    paintImage();
    // Only a change to what picks the image repaints it (typing a description
    // notifies too). Delete and Unlink from here repaint themselves, since a
    // deleted name match changes nothing on the item.
    const imageKey = () => {
      const current = liveItem();
      return JSON.stringify([current.name, current.imageFile ?? null, current.imageSource ?? null]);
    };
    let lastImageKey = imageKey();
    this._itemEditorUnsubscribe = QM.state.subscribe(() => {
      const key = imageKey();
      if (key === lastImageKey) return;
      lastImageKey = key;
      paintImage();
    });

    const nameInput = QM.smallInput("input");
    nameInput.type = "text";
    nameInput.value = item.name;
    nameInput.style.width = "100%";
    nameInput.style.boxSizing = "border-box";
    nameInput.style.fontWeight = "600";
    // Renaming pushes through to any saved outfit's own snapshot of this
    // item too (server.mjs's items PATCH route), so a renamed item doesn't
    // show its old name the next time an outfit that equips it is re-equipped.
    nameInput.addEventListener("change", () => {
      const name = nameInput.value.trim();
      if (name) QM.state.updateItem(item.id, { name });
      else nameInput.value = item.name; // Empty isn't a valid name — revert rather than submit it.
    });

    const slotSelect = QM.defaultSlotSelect(item);
    slotSelect.style.width = "100%";
    slotSelect.style.boxSizing = "border-box";

    const storedLine = document.createElement("div");
    Object.assign(storedLine.style, { display: "flex", alignItems: "center", gap: "6px" });
    const storedLabel = document.createElement("span");
    storedLabel.textContent = "Stored at:";
    Object.assign(storedLabel.style, {
      fontSize: "11px",
      color: "var(--muted-foreground, currentcolor)",
      whiteSpace: "nowrap",
    });
    const storedInput = QM.smallInput("input");
    storedInput.type = "text";
    storedInput.placeholder = "bag";
    storedInput.value = item.location.startsWith("stored:") ? item.location.slice("stored:".length) : "";
    storedInput.style.flex = "1";
    storedInput.addEventListener("change", () => {
      const text = storedInput.value.trim();
      QM.state.updateItem(item.id, { location: text ? `stored:${text}` : "bag" });
    });
    storedLine.append(storedLabel, storedInput);

    const description = QM.descriptionTextarea(item.description, (value) =>
      QM.state.updateItem(item.id, { description: value }),
    );
    description.rows = 4;

    // Sits at the description's top-left: locked, no automatic agent change
    // reaches this description (server.mjs's applyAgentItemChange). Tracks
    // its own state since `item` is the snapshot this editor opened with.
    let locked = item.descriptionLocked === true;
    const lockLine = document.createElement("div");
    Object.assign(lockLine.style, { display: "flex", alignItems: "center", gap: "6px", marginBottom: "-4px" });
    const lockButton = QM.button("", { bg: "transparent", border: true, fg: "inherit" });
    Object.assign(lockButton.style, {
      width: "24px",
      padding: "2px 0",
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
    });
    const lockHint = document.createElement("span");
    Object.assign(lockHint.style, { fontSize: "11px", color: "var(--muted-foreground, currentcolor)" });
    const paintLock = () => {
      lockButton.replaceChildren(qmBuildSmallIcon(locked ? QM_LOCK_ICON_MARKUP : QM_UNLOCK_ICON_MARKUP, 13));
      lockButton.style.color = locked ? QM_COLOR_WARNING : "inherit";
      lockButton.title = locked ? "Unlock description" : "Lock description";
      lockButton.setAttribute("aria-label", lockButton.title);
      lockButton.setAttribute("aria-pressed", String(locked));
      lockHint.textContent = locked ? "Locked: the agent can't change this description" : "Description";
    };
    lockButton.addEventListener("click", () => {
      locked = !locked;
      paintLock();
      QM.state.setDescriptionLocked(item.id, locked);
    });
    paintLock();
    lockLine.append(lockButton, lockHint);

    this.itemEditorBackdrop = this._openDialog({
      title: "Edit item",
      width: "max-w-xs",
      panelWidth: "280px",
      onClose: () => this._closeItemEditor(),
      children: [
        imageRow,
        removeChoice,
        nameInput,
        imageFileLine,
        QM.hostControl(slotSelect, "Default slot"),
        storedLine,
        lockLine,
        description,
      ],
    });
  },

  _closeItemEditor() {
    this._itemEditorUnsubscribe?.();
    this._itemEditorUnsubscribe = null;
    this.itemEditorBackdrop?.remove();
    this.itemEditorBackdrop = null;
  },

  // The same shell as _openItemEditor (_openDialog) — this one holds what
  // used to be the outfit card's own inline fields (name, description,
  // portrait); the "Update" resnapshot action lives directly on the card
  // instead (between Edit and Equip), since it acts on the currently-equipped
  // state rather than editing a field, so it doesn't belong behind this
  // modal like the others. Every
  // field still auto-applies on change/blur; no Save button here either,
  // since nothing in this modal is a pending edit the way a brand-new
  // outfit's fields are in _openSaveOutfitModal.
  _openOutfitEditor(outfit) {
    this._closeOutfitEditor();
    const imageRow = document.createElement("div");
    Object.assign(imageRow.style, { display: "flex", justifyContent: "center" });
    imageRow.appendChild(this._buildOutfitPortraitControl(outfit, 96));

    const nameInput = QM.smallInput("input");
    nameInput.type = "text";
    nameInput.value = outfit.name;
    nameInput.style.width = "100%";
    nameInput.style.boxSizing = "border-box";
    nameInput.style.fontWeight = "600";
    nameInput.addEventListener("change", () => {
      const name = nameInput.value.trim();
      if (name) QM.state.updateOutfit(outfit.id, { name });
      else nameInput.value = outfit.name; // Empty isn't a valid name — revert rather than submit it.
    });

    const description = QM.descriptionTextarea(outfit.description, (value) =>
      QM.state.updateOutfit(outfit.id, { description: value }),
    );
    description.rows = 4;

    this.outfitEditorBackdrop = this._openDialog({
      title: "Edit outfit",
      width: "max-w-xs",
      panelWidth: "280px",
      onClose: () => this._closeOutfitEditor(),
      children: [imageRow, nameInput, description],
    });
  },

  _closeOutfitEditor() {
    this.outfitEditorBackdrop?.remove();
    this.outfitEditorBackdrop = null;
  },

  // Unlike the editors above, this one really is a pending-edit form with a
  // real Save step — there's no outfit id yet for a field to auto-apply
  // against. The image control is a plain staged file picker (not
  // _buildOutfitPortraitControl, which uploads immediately via an outfit id
  // this doesn't have yet): picking a file just compresses it and holds the
  // resulting data URL in `stagedImageDataUrl` until Save actually creates
  // the outfit and learns its id. QM.state.createOutfit's own response
  // updates QM.state.outfits in place (05-state.js's _mutate). Compare IDs
  // only after a successful create, so a failed save cannot replace an
  // existing outfit's portrait.
  _openSaveOutfitModal() {
    this._closeSaveOutfitModal();
    let stagedImageDataUrl = null;
    const imageRow = document.createElement("div");
    Object.assign(imageRow.style, { display: "flex", justifyContent: "center" });
    const imageWrapper = document.createElement("div");
    Object.assign(imageWrapper.style, { position: "relative", width: "96px", height: "96px" });
    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = "image/png,image/jpeg,image/webp";
    fileInput.style.display = "none";
    const thumbButton = document.createElement("button");
    thumbButton.type = "button";
    thumbButton.title = "Add portrait";
    Object.assign(thumbButton.style, {
      width: "96px",
      height: "96px",
      padding: "0",
      cursor: "pointer",
      borderRadius: "var(--radius, 4px)",
      overflow: "hidden",
      background: "var(--muted, rgba(128,128,128,0.15))",
      border: "1px dashed var(--border, rgba(128,128,128,0.4))",
      fontSize: "38px",
      lineHeight: "1",
      color: "var(--muted-foreground, currentcolor)",
    });
    thumbButton.textContent = "+";
    thumbButton.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", async () => {
      const file = fileInput.files && fileInput.files[0];
      fileInput.value = "";
      if (!file) return;
      try {
        stagedImageDataUrl = await QM.compressImageFile(file);
        thumbButton.textContent = "";
        thumbButton.style.border = "1px solid var(--border, rgba(128,128,128,0.3))";
        const preview = document.createElement("img");
        preview.alt = "Outfit portrait preview";
        Object.assign(preview.style, { width: "100%", height: "100%", objectFit: "cover", display: "block" });
        preview.src = stagedImageDataUrl;
        thumbButton.replaceChildren(preview);
      } catch (error) {
        QM.state.error = error && error.message ? error.message : String(error);
        QM.state._notify();
      }
    });
    imageWrapper.append(thumbButton, fileInput);
    imageRow.appendChild(imageWrapper);

    const nameInput = QM.smallInput("input");
    nameInput.type = "text";
    nameInput.placeholder = "Outfit name";
    nameInput.required = true;
    nameInput.style.width = "100%";
    nameInput.style.boxSizing = "border-box";

    const descriptionInput = QM.smallInput("textarea");
    descriptionInput.placeholder = "Description (fed to appearance when selected)";
    descriptionInput.rows = 3;
    Object.assign(descriptionInput.style, {
      width: "100%",
      boxSizing: "border-box",
      resize: "vertical",
      font: "inherit",
    });

    const saveButton = QM.button("Save", { bg: QM_COLOR_SUCCESS, fg: QM_COLOR_SUCCESS_FG });
    saveButton.style.width = "100%";
    saveButton.addEventListener("click", async () => {
      const name = nameInput.value.trim();
      if (!name) return;
      saveButton.disabled = true;
      const chatId = QM.state.chatId;
      const existingIds = new Set((QM.state.outfits ?? []).map((outfit) => outfit.id));
      const outcome = await QM.state.createOutfit({ name, description: descriptionInput.value });
      if (!outcome?.ok || chatId !== QM.state.chatId || this.saveOutfitBackdrop !== dialog) {
        saveButton.disabled = false;
        return;
      }
      const created = (outcome.result.outfits ?? []).find((outfit) => !existingIds.has(outfit.id));
      if (stagedImageDataUrl && created) {
        await QM.state.uploadOutfitPortrait(created.id, stagedImageDataUrl);
      }
      saveButton.disabled = false;
      if (chatId !== QM.state.chatId || this.saveOutfitBackdrop !== dialog) return;
      this._closeSaveOutfitModal();
    });

    const dialog = this._openDialog({
      title: "Save current outfit",
      width: "max-w-xs",
      panelWidth: "280px",
      border: QM_COLOR_SUCCESS,
      onClose: () => this._closeSaveOutfitModal(),
      children: [imageRow, nameInput, descriptionInput, saveButton],
    });
    this.saveOutfitBackdrop = dialog;
  },

  _closeSaveOutfitModal() {
    this.saveOutfitBackdrop?.remove();
    this.saveOutfitBackdrop = null;
  },

  // A modal rather than the old inline collapse/expand toggle: a toggle
  // button has the awkward property that a second click could mean either
  // "collapse this" or "submit," which is exactly the ambiguity a modal
  // avoids. Same shell as _openSaveOutfitModal (_openDialog); the form
  // itself is _buildAddItemForm's, unchanged internally, just rebuilt fresh
  // each open so it always starts blank.
  _openAddItemModal() {
    this._closeAddItemModal();
    this.addItemBackdrop = this._openDialog({
      title: "Add item",
      width: "max-w-sm",
      panelWidth: "320px",
      border: QM_COLOR_SUCCESS,
      onClose: () => this._closeAddItemModal(),
      children: [this._buildAddItemForm(() => this._closeAddItemModal())],
    });
  },

  _closeAddItemModal() {
    this.addItemBackdrop?.remove();
    this.addItemBackdrop = null;
  },
};

// ===== 11-wardrobe.js =====
// Build Wardrobe: a one-shot, user-triggered LLM generation of new items +
// outfits from a free-text style direction (see server.mjs's
// generateWardrobeProposal/applyGeneratedWardrobe for the actual generation
// and commit logic). Attaches onto QM.dock (built in 10-dock.js) rather
// than being folded into that already-large file -- cross-file references
// work fine here since everything below only ever runs from event-handler
// closures, well after the whole bundle has finished loading (same pattern
// 15-panel.js already relies on for constants defined in 90-element.js).
//
// No per-item editing in this first version -- Confirm/Retry/Cancel only,
// matching exactly what was asked for. A future version could let someone
// uncheck individual proposed items/outfits before confirming.

// Friendlier text for the known server-side failure codes (raw codes come
// through as the thrown Error's own .message -- see qmRequest's own
// (body?.error) fallback in 00-api.js); anything else (e.g. the 400
// "A style direction is required" validation message) is already
// human-readable and passes through unchanged.
const QM_WARDROBE_ERROR_MESSAGES = {
  truncated: "The response was too long — try a shorter or simpler direction.",
  "no-connection": "No language model connection is available for this chat.",
  "generation-failed": "The wardrobe could not be generated. Try again.",
};

Object.assign(QM.dock, {
  _wardrobeDirection: "",
  _wardrobeIncludePersonaContext: true,
  // The run the window shows, or null for the form. A run is one request and
  // its reply: { sheet, viewState ("loading" | "preview" | "hidden" |
  // "error"), proposal, hiddenMatches (server.mjs's wardrobeHiddenMatches),
  // hiddenChoices ({ [itemId]: { action, show } }), show (the asking chat's
  // starting Show), error, summary, confirming }.
  _wardrobeRun: null,
  // A generation outlives the modal, the dock and a change of chat: closing
  // either while the model is working must not lose the reply (it is slow and
  // costs a call). Each sheet keeps its newest run here until it is added or
  // discarded, and the review opens by itself, at once if the dock is open on
  // that sheet, else the next time it is.
  _wardrobeRuns: new Map(),
  _wardrobeContentContainer: null,
  // Bumped every time the modal closes (including the close-then-reopen
  // _openWardrobeBuilder already does) -- lets _submitWardrobeConfirm tell a
  // still-in-flight confirm from a previous session apart from the current
  // one, so a stale response can't overwrite what the user's looking at now.
  _wardrobeSessionToken: 0,

  _wardrobeCurrentSheet() {
    return `${QM.state.chatId}|${QM_OWNER_ID}`;
  },

  // This sheet's request in flight, or its reply not yet answered.
  _wardrobeWaitingRun() {
    const run = this._wardrobeRuns.get(this._wardrobeCurrentSheet());
    if (!run || run.confirming) return null;
    const view = run.viewState;
    const waiting = view === "loading" || view === "hidden" || view === "error" || (view === "preview" && !run.summary);
    return waiting ? run : null;
  },

  // Cancel, Try Again, and Close after adding: this sheet's run is done with.
  _forgetWardrobeRun() {
    const run = this._wardrobeRun;
    if (run && this._wardrobeRuns.get(run.sheet) === run) this._wardrobeRuns.delete(run.sheet);
    this._wardrobeRun = null;
  },

  _discardWardrobe() {
    this._forgetWardrobeRun();
    this._closeWardrobeBuilder();
  },

  // Called when the dock opens: shows a reply that came back while it was shut.
  _resumeWardrobe() {
    const run = this._wardrobeWaitingRun();
    if (!this.wardrobeBuilderBackdrop && run && run.viewState !== "loading") this._openWardrobeBuilder();
  },

  _openWardrobeBuilder() {
    this._closeWardrobeBuilder();
    // Picks up where it was when there is something waiting for this sheet;
    // another sheet's run stays where it is.
    this._wardrobeRun = this._wardrobeWaitingRun();

    const contentContainer = document.createElement("div");
    Object.assign(contentContainer.style, { display: "flex", flexDirection: "column", gap: "8px" });
    this._wardrobeContentContainer = contentContainer;
    this.wardrobeBuilderBackdrop = this._openDialog({
      title: "Build wardrobe",
      width: "max-w-sm",
      panelWidth: "360px",
      border: QM_COLOR_SUCCESS,
      onClose: () => this._closeWardrobeBuilder(),
      children: [contentContainer],
    });

    this._renderWardrobeBuilderContent();
  },

  _closeWardrobeBuilder() {
    this._wardrobeSessionToken++;
    this.wardrobeBuilderBackdrop?.remove();
    this.wardrobeBuilderBackdrop = null;
    this._wardrobeContentContainer = null;
  },

  _renderWardrobeBuilderContent() {
    if (!this._wardrobeContentContainer) return;
    const view = this._wardrobeRun?.viewState ?? "form";
    const node =
      view === "loading"
        ? this._renderWardrobeBuilderLoading()
        : view === "preview"
          ? this._renderWardrobeBuilderPreview()
          : view === "hidden"
            ? this._renderWardrobeHiddenChoices()
            : view === "error"
              ? this._renderWardrobeBuilderError()
              : this._renderWardrobeBuilderForm();
    this._wardrobeContentContainer.replaceChildren(node);
  },

  _renderWardrobeBuilderForm() {
    const fragment = document.createDocumentFragment();

    const directionInput = QM.smallInput("textarea");
    directionInput.placeholder =
      'Describe the outfits you want, e.g. "Build me 3 outfits, something casual with jeans and a jacket, something for cold weather with a hat and gloves, and something rugged with full suit of fancy armor and a glaive"';
    directionInput.rows = 5;
    directionInput.value = this._wardrobeDirection;
    Object.assign(directionInput.style, {
      width: "100%",
      boxSizing: "border-box",
      resize: "vertical",
      font: "inherit",
    });

    const contextRow = document.createElement("label");
    Object.assign(contextRow.style, { display: "flex", alignItems: "center", gap: "6px", fontSize: "11px" });
    const contextCheckbox = document.createElement("input");
    contextCheckbox.type = "checkbox";
    contextCheckbox.checked = this._wardrobeIncludePersonaContext;
    contextCheckbox.addEventListener("change", () => {
      this._wardrobeIncludePersonaContext = contextCheckbox.checked;
    });
    const contextLabel = document.createElement("span");
    contextLabel.textContent = "Include persona details (description, personality, appearance)";
    contextRow.append(QM.hostControl(contextCheckbox), contextLabel);

    const generateButton = QM.button("Generate", { bg: QM_COLOR_SUCCESS, fg: QM_COLOR_SUCCESS_FG });
    generateButton.style.width = "100%";
    generateButton.disabled = !this._wardrobeDirection.trim();
    generateButton.addEventListener("click", () => this._submitWardrobeGeneration());

    directionInput.addEventListener("input", () => {
      this._wardrobeDirection = directionInput.value;
      generateButton.disabled = !directionInput.value.trim();
    });

    fragment.append(directionInput, contextRow, generateButton);
    return fragment;
  },

  _renderWardrobeBuilderLoading() {
    const node = document.createElement("div");
    node.textContent = "Generating wardrobe… You can close this; the result will open here when it is ready.";
    Object.assign(node.style, {
      fontSize: "12px",
      textAlign: "center",
      padding: "12px 0",
      color: "var(--muted-foreground, inherit)",
    });
    return node;
  },

  async _submitWardrobeGeneration() {
    const run = {
      sheet: this._wardrobeCurrentSheet(),
      viewState: "loading",
      proposal: null,
      hiddenMatches: [],
      hiddenChoices: {},
      // Show starts from the access setting of the chat that asked.
      show: qmAccessModeShows(QM.state.hiddenItemAccess),
      error: null,
      summary: null,
      confirming: false,
    };
    this._wardrobeRuns.set(run.sheet, run);
    this._wardrobeRun = run;
    this._renderWardrobeBuilderContent();
    try {
      const result = await QM.state.generateWardrobe(this._wardrobeDirection, this._wardrobeIncludePersonaContext);
      if (this._wardrobeRuns.get(run.sheet) !== run) return; // discarded, or a newer request replaced this one
      run.proposal = result.proposal;
      run.hiddenMatches = result.hiddenMatches ?? [];
      run.hiddenChoices = Object.fromEntries(
        run.hiddenMatches.map((match) => [match.itemId, { action: "skip", show: run.show }]),
      );
      run.viewState = "preview";
    } catch (error) {
      if (this._wardrobeRuns.get(run.sheet) !== run) return;
      const code = error && error.message;
      run.error = (code && QM_WARDROBE_ERROR_MESSAGES[code]) || code || "The wardrobe could not be generated.";
      run.viewState = "error";
    }
    // Still open on this run: show it. Closed with the dock open on this
    // sheet: open the review. Otherwise it waits for _resumeWardrobe.
    if (this.wardrobeBuilderBackdrop && this._wardrobeRun === run) this._renderWardrobeBuilderContent();
    else if (this.isOpenFlag) this._resumeWardrobe();
  },

  // Sectioned, not one run-on sentence — a wardrobe touching a dozen
  // existing items reads as an unreadable wall of text otherwise (found via
  // real testing). A bold stat line, then each list (reused/skipped) gets
  // its own labeled <ul>, one entry per line.
  _buildWardrobeSummaryNode(summary) {
    const container = document.createElement("div");
    Object.assign(container.style, { fontSize: "12px", display: "flex", flexDirection: "column", gap: "8px" });

    const statParts = [];
    if (summary.createdItemNames.length > 0) statParts.push(`${summary.createdItemNames.length} item(s)`);
    if (summary.createdOutfitNames.length > 0) statParts.push(`${summary.createdOutfitNames.length} outfit(s)`);
    const statLine = document.createElement("div");
    statLine.style.fontWeight = "600";
    statLine.textContent = statParts.length > 0 ? `Added ${statParts.join(" and ")}.` : "Nothing new to add.";
    container.appendChild(statLine);

    const buildList = (label, entries) => {
      if (entries.length === 0) return;
      const section = document.createElement("div");
      const sectionLabel = document.createElement("div");
      sectionLabel.textContent = label;
      sectionLabel.style.opacity = "0.85";
      const list = document.createElement("ul");
      Object.assign(list.style, { margin: "2px 0 0", paddingLeft: "18px" });
      for (const entry of entries) {
        const item = document.createElement("li");
        item.textContent = entry;
        list.appendChild(item);
      }
      section.append(sectionLabel, list);
      container.appendChild(section);
    };

    buildList("Reused from your existing inventory:", summary.reusedItemNames);
    buildList(
      "Skipped:",
      summary.skipped.map((entry) =>
        entry.reason === "duplicate-name"
          ? `"${entry.name}" — an outfit with that name already exists`
          : entry.reason === "hidden"
            ? `"${entry.itemName}" in "${entry.outfitName}" — a hidden item you skipped`
            : `"${entry.itemName}" in "${entry.outfitName}" — that slot was already used`,
      ),
    );

    return container;
  },

  _renderWardrobeBuilderPreview() {
    const fragment = document.createDocumentFragment();

    if (this._wardrobeRun.summary) {
      const { summary } = this._wardrobeRun;
      fragment.append(this._buildWardrobeSummaryNode(summary));
      if (summary.createdItemNames.length > 0 || summary.createdOutfitNames.length > 0) {
        const imagesButton = QM.button("Generate missing images…", { border: true });
        imagesButton.style.width = "100%";
        imagesButton.addEventListener("click", () => {
          this._discardWardrobe();
          this._openMissingImages();
        });
        fragment.append(imagesButton);
      }
      const closeButton = QM.button("Close", { border: true });
      closeButton.style.width = "100%";
      closeButton.addEventListener("click", () => this._discardWardrobe());
      fragment.append(closeButton);
      return fragment;
    }

    const proposal = this._wardrobeRun.proposal;
    const list = document.createElement("div");
    Object.assign(list.style, {
      display: "flex",
      flexDirection: "column",
      gap: "6px",
      fontSize: "12px",
      maxHeight: "260px",
      overflowY: "auto",
    });

    for (const outfit of proposal.outfits) {
      const row = document.createElement("div");
      Object.assign(row.style, {
        border: "1px solid var(--border, rgba(128,128,128,0.3))",
        borderRadius: "var(--radius, 4px)",
        padding: "6px",
      });
      const name = document.createElement("strong");
      name.textContent = outfit.name;
      const description = document.createElement("div");
      description.textContent = outfit.description || "";
      description.style.opacity = "0.85";
      const members = document.createElement("div");
      members.textContent = outfit.itemNames.join(", ");
      Object.assign(members.style, { opacity: "0.7", fontSize: "11px" });
      row.append(name, description, members);
      list.appendChild(row);
    }
    if (proposal.items.length > 0) {
      const itemsRow = document.createElement("div");
      Object.assign(itemsRow.style, { fontSize: "11px", opacity: "0.7" });
      itemsRow.textContent = `New items: ${proposal.items.map((item) => item.name).join(", ")}`;
      list.appendChild(itemsRow);
    }

    const buttonRow = document.createElement("div");
    Object.assign(buttonRow.style, { display: "flex", gap: "6px" });
    const confirmButton = QM.button("Confirm and add to inventory", { bg: QM_COLOR_SUCCESS, fg: QM_COLOR_SUCCESS_FG });
    confirmButton.style.flex = "1";
    if (this._wardrobeRun.hiddenMatches.length > 0) {
      confirmButton.textContent = "Next: Hidden items";
      confirmButton.addEventListener("click", () => {
        this._wardrobeRun.viewState = "hidden";
        this._renderWardrobeBuilderContent();
      });
    } else {
      confirmButton.addEventListener("click", () => this._submitWardrobeConfirm(confirmButton));
    }
    const retryButton = QM.button("Retry", { border: true });
    retryButton.addEventListener("click", () => this._submitWardrobeGeneration());
    const cancelButton = QM.button("Cancel", { border: true });
    cancelButton.addEventListener("click", () => this._discardWardrobe());
    buttonRow.append(confirmButton, retryButton, cancelButton);

    fragment.append(list, buttonRow);
    return fragment;
  },

  // The step before committing whenever the proposal uses hidden items:
  // each one's details beside the new ones, then Overwrite / Keep / Skip
  // (skipping drops it from its outfits) and whether to show it again.
  _renderWardrobeHiddenChoices() {
    const fragment = document.createDocumentFragment();
    const intro = document.createElement("div");
    intro.textContent = "This wardrobe uses hidden items. Choose what happens to each one.";
    Object.assign(intro.style, { fontSize: "12px" });

    const list = document.createElement("div");
    Object.assign(list.style, {
      display: "flex",
      flexDirection: "column",
      gap: "6px",
      fontSize: "12px",
      maxHeight: "300px",
      overflowY: "auto",
    });
    for (const match of this._wardrobeRun.hiddenMatches) list.appendChild(this._buildWardrobeHiddenMatchRow(match));

    const buttonRow = document.createElement("div");
    Object.assign(buttonRow.style, { display: "flex", gap: "6px" });
    const confirmButton = QM.button("Confirm and add to inventory", { bg: QM_COLOR_SUCCESS, fg: QM_COLOR_SUCCESS_FG });
    confirmButton.style.flex = "1";
    confirmButton.addEventListener("click", () => this._submitWardrobeConfirm(confirmButton));
    const backButton = QM.button("Back", { border: true });
    backButton.addEventListener("click", () => {
      this._wardrobeRun.viewState = "preview";
      this._renderWardrobeBuilderContent();
    });
    buttonRow.append(confirmButton, backButton);

    fragment.append(intro, list, buttonRow);
    return fragment;
  },

  _buildWardrobeHiddenMatchRow(match) {
    const choice = this._wardrobeRun.hiddenChoices[match.itemId];
    const row = document.createElement("div");
    Object.assign(row.style, {
      border: "1px solid var(--border, rgba(128,128,128,0.3))",
      borderRadius: "var(--radius, 4px)",
      padding: "6px",
      display: "flex",
      flexDirection: "column",
      gap: "6px",
    });
    const name = document.createElement("strong");
    name.textContent = match.name;
    row.appendChild(name);

    const sides = document.createElement("div");
    Object.assign(sides.style, { display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: "8px" });
    const side = (title, description) => {
      const column = document.createElement("div");
      const heading = document.createElement("div");
      heading.textContent = title;
      Object.assign(heading.style, { fontSize: "11px", fontWeight: "600" });
      const body = document.createElement("div");
      body.textContent = description || "(no description)";
      Object.assign(body.style, {
        fontSize: "11px",
        opacity: "0.85",
        maxHeight: "84px",
        overflowY: "auto",
        wordBreak: "break-word",
        fontStyle: description ? "normal" : "italic",
      });
      column.append(heading, body);
      return column;
    };
    sides.append(
      side(match.descriptionLocked ? "Hidden item (locked)" : "Hidden item", match.description),
      match.proposed
        ? side("New", match.proposed.description)
        : side("New", "Only named in an outfit — no new details."),
    );
    row.appendChild(sides);

    const showLabel = document.createElement("label");
    const showBox = document.createElement("input");
    const options = [
      { value: "overwrite", label: "Overwrite with new details", disabled: !match.proposed },
      { value: "keep", label: "Keep hidden item's details" },
      { value: "skip", label: "Skip (leave it out of these outfits)" },
    ];
    const optionsColumn = document.createElement("div");
    Object.assign(optionsColumn.style, { display: "flex", flexDirection: "column", gap: "2px", fontSize: "11px" });
    for (const option of options) {
      const label = document.createElement("label");
      Object.assign(label.style, {
        display: "flex",
        alignItems: "center",
        gap: "4px",
        cursor: option.disabled ? "default" : "pointer",
        opacity: option.disabled ? "0.5" : "1",
      });
      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = `qm-wardrobe-hidden-${match.itemId}`;
      radio.value = option.value;
      radio.checked = choice.action === option.value;
      radio.disabled = Boolean(option.disabled);
      radio.addEventListener("change", () => {
        if (!radio.checked) return;
        choice.action = option.value;
        showBox.disabled = option.value === "skip";
        showLabel.style.opacity = showBox.disabled ? "0.5" : "1";
      });
      const text = document.createElement("span");
      text.textContent = option.label;
      label.append(radio, text);
      optionsColumn.appendChild(label);
    }
    row.appendChild(optionsColumn);

    Object.assign(showLabel.style, { display: "flex", alignItems: "center", gap: "4px", fontSize: "11px" });
    showBox.type = "checkbox";
    showBox.checked = choice.show;
    showBox.disabled = choice.action === "skip";
    showLabel.style.opacity = showBox.disabled ? "0.5" : "1";
    showBox.addEventListener("change", () => {
      choice.show = showBox.checked;
    });
    const showText = document.createElement("span");
    showText.textContent = "Show (unhide) this item";
    showLabel.append(QM.hostControl(showBox), showText);
    row.appendChild(showLabel);
    return row;
  },

  async _submitWardrobeConfirm(confirmButton) {
    const run = this._wardrobeRun;
    if (!run) return;
    // Added only to the sheet it was made for. If the chat changed under the
    // open window, the review waits for that chat instead.
    if (run.sheet !== this._wardrobeCurrentSheet()) {
      this._closeWardrobeBuilder();
      return;
    }
    const token = this._wardrobeSessionToken;
    const showing = () =>
      token === this._wardrobeSessionToken && this._wardrobeRun === run && run.sheet === this._wardrobeCurrentSheet();
    confirmButton.disabled = true;
    // Being added: no longer something to show again if the window is closed now.
    run.confirming = true;
    try {
      const result = await QM.state.confirmWardrobe(run.proposal, run.hiddenChoices);
      run.summary = result.summary;
      run.viewState = "preview";
      if (showing()) this._renderWardrobeBuilderContent();
    } catch (error) {
      // Not added: the review is waiting again, here or when the dock next opens on its sheet.
      run.confirming = false;
      run.error = (error && error.message) || "The wardrobe could not be added.";
      run.viewState = "error";
      if (!showing()) return;
      confirmButton.disabled = false;
      this._renderWardrobeBuilderContent();
    }
  },

  _renderWardrobeBuilderError() {
    const fragment = document.createDocumentFragment();
    const message = document.createElement("div");
    message.textContent = this._wardrobeRun?.error || "Something went wrong.";
    Object.assign(message.style, { fontSize: "12px", color: QM_COLOR_DANGER });
    const buttonRow = document.createElement("div");
    Object.assign(buttonRow.style, { display: "flex", gap: "6px" });
    const tryAgainButton = QM.button("Try again", { border: true });
    tryAgainButton.addEventListener("click", () => {
      this._forgetWardrobeRun();
      this._renderWardrobeBuilderContent();
    });
    const cancelButton = QM.button("Cancel", { border: true });
    cancelButton.addEventListener("click", () => this._discardWardrobe());
    buttonRow.append(tryAgainButton, cancelButton);
    fragment.append(message, buttonRow);
    return fragment;
  },
});

// ===== 12-image-gen.js =====
// Generate Image: an AI-generated alternative to uploading an item image or
// outfit portrait, ported from the legacy RPG Inventory extension's own
// Generate/Upload menu + editable "review prompt" step (see server.mjs's
// buildItemImagePrompt/buildOutfitPortraitPrompt/generateImageViaEngine for
// the actual prompt-building and generation logic). Attaches onto QM.dock
// (built in 10-dock.js), same cross-file pattern 11-wardrobe.js already uses.
//
// Neither route this calls writes to storage -- the "Generate" step returns
// an unsaved data URL, which this file then hands to the ALREADY-EXISTING
// QM.state.uploadItemImage/uploadOutfitPortrait to actually persist it,
// exactly like a real upload would (see server.mjs's own comment on why).

// Friendlier text for the known server-side failure codes, same convention
// QM_WARDROBE_ERROR_MESSAGES (11-wardrobe.js) uses.
const QM_IMAGE_GEN_ERROR_MESSAGES = {
  "no-image-connection":
    "No image connection is configured. Choose one in Settings → Image generation, or use Upload instead.",
  "engine-unreachable": "Could not reach the Engine's own image-generation API.",
  "generation-failed": "Image generation failed. Try again, or use Upload instead.",
};

Object.assign(QM.dock, {
  _imageGenViewState: "choice", // "choice" | "prompt" | "loading" | "error"
  _imageGenKind: null, // "item" | "outfit"
  _imageGenSubjectId: null,
  _imageGenFileInput: null, // the existing hidden <input type=file>, reused for "Upload"
  _imageGenHasConnections: null, // null = still checking, true/false once resolved
  _imageGenConnectionsError: false, // the check itself failed (distinct from "checked, found none")
  _imageGenPrompt: "",
  _imageGenLoadingLabel: "",
  _imageGenError: null,
  _imageGenContentContainer: null,
  // Bumped every time the modal closes (including the close-then-reopen
  // _openImageGenModal already does) -- lets _submitImageGenGenerate tell a
  // still-in-flight generation from a previous session apart from the
  // current one, so a stale result can't get uploaded onto whatever item,
  // outfit, or chat happens to be open when it finally finishes.
  _imageGenSessionToken: 0,

  _openImageGenModal({ kind, subjectId, fileInput }) {
    this._closeImageGenModal();
    this._imageGenKind = kind;
    this._imageGenSubjectId = subjectId;
    this._imageGenFileInput = fileInput;
    this._imageGenViewState = "choice";
    this._imageGenHasConnections = null;
    this._imageGenConnectionsError = false;
    this._imageGenPrompt = "";
    this._imageGenError = null;

    const contentContainer = document.createElement("div");
    Object.assign(contentContainer.style, { display: "flex", flexDirection: "column", gap: "8px" });
    this._imageGenContentContainer = contentContainer;
    this.imageGenBackdrop = this._openDialog({
      title: kind === "outfit" ? "Add outfit portrait" : "Add item image",
      width: "max-w-sm",
      panelWidth: "360px",
      border: QM_COLOR_SUCCESS,
      onClose: () => this._closeImageGenModal(),
      children: [contentContainer],
    });

    this._renderImageGenContent();
    this._checkImageGenConnections();
  },

  _closeImageGenModal() {
    this._imageGenSessionToken++;
    this.imageGenBackdrop?.remove();
    this.imageGenBackdrop = null;
    this._imageGenContentContainer = null;
  },

  async _checkImageGenConnections() {
    const token = this._imageGenSessionToken;
    this._imageGenHasConnections = null;
    this._imageGenConnectionsError = false;
    this._renderImageGenContent();
    try {
      const connections = await QM.listImageConnections();
      if (token !== this._imageGenSessionToken) return;
      this._imageGenHasConnections = connections.length > 0;
    } catch {
      if (token !== this._imageGenSessionToken) return;
      this._imageGenHasConnections = false;
      this._imageGenConnectionsError = true;
    }
    this._renderImageGenContent();
  },

  _renderImageGenContent() {
    if (!this._imageGenContentContainer) return;
    const node =
      this._imageGenViewState === "loading"
        ? this._renderImageGenLoading()
        : this._imageGenViewState === "prompt"
          ? this._renderImageGenPrompt()
          : this._imageGenViewState === "error"
            ? this._renderImageGenError()
            : this._renderImageGenChoice();
    this._imageGenContentContainer.replaceChildren(node);
  },

  _renderImageGenChoice() {
    const fragment = document.createDocumentFragment();

    if (this._imageGenHasConnections === null) {
      const checking = document.createElement("div");
      checking.textContent = "Checking for an image connection…";
      Object.assign(checking.style, { fontSize: "12px", color: "var(--muted-foreground, inherit)" });
      fragment.appendChild(checking);
    } else if (this._imageGenConnectionsError) {
      const message = document.createElement("div");
      Object.assign(message.style, { fontSize: "11px", color: "var(--muted-foreground, inherit)" });
      message.textContent = "Could not check for an image connection — you can still upload.";
      const retry = document.createElement("button");
      retry.type = "button";
      retry.textContent = "↻ Retry";
      Object.assign(retry.style, {
        marginLeft: "6px",
        background: "none",
        border: "none",
        color: "var(--primary, currentcolor)",
        cursor: "pointer",
        font: "inherit",
        fontSize: "11px",
        padding: "0",
      });
      retry.addEventListener("click", () => this._checkImageGenConnections());
      message.appendChild(retry);
      fragment.appendChild(message);
    } else if (!this._imageGenHasConnections) {
      const message = document.createElement("div");
      message.textContent =
        "No image connection selected. Choose one in Settings → Image generation to generate. You can still upload an image below.";
      Object.assign(message.style, { fontSize: "11px", color: "var(--muted-foreground, inherit)" });
      fragment.appendChild(message);
    }

    const buttonRow = document.createElement("div");
    Object.assign(buttonRow.style, { display: "flex", gap: "6px" });

    if (this._imageGenHasConnections) {
      const generateButton = QM.button("Generate", { bg: QM_COLOR_SUCCESS, fg: QM_COLOR_SUCCESS_FG });
      generateButton.style.flex = "1";
      generateButton.addEventListener("click", () => this._submitImageGenPromptPreview());
      buttonRow.appendChild(generateButton);
    }

    const uploadButton = QM.button("Upload", { border: true });
    uploadButton.style.flex = "1";
    uploadButton.addEventListener("click", () => {
      this._imageGenFileInput?.click();
      this._closeImageGenModal();
    });
    buttonRow.appendChild(uploadButton);

    fragment.appendChild(buttonRow);
    return fragment;
  },

  async _submitImageGenPromptPreview() {
    const token = this._imageGenSessionToken;
    const chatId = QM.state.chatId;
    const kind = this._imageGenKind;
    const subjectId = this._imageGenSubjectId;
    this._imageGenViewState = "loading";
    this._imageGenLoadingLabel = "Building prompt…";
    this._renderImageGenContent();
    try {
      const result =
        kind === "outfit"
          ? await QM.outfitPortraitPromptPreview(chatId, QM_OWNER_ID, subjectId)
          : await QM.itemImagePromptPreview(chatId, QM_OWNER_ID, subjectId);
      if (token !== this._imageGenSessionToken || chatId !== QM.state.chatId) return;
      this._imageGenPrompt = result.prompt;
      this._imageGenViewState = "prompt";
    } catch (error) {
      if (token !== this._imageGenSessionToken || chatId !== QM.state.chatId) return;
      const code = error && error.message;
      this._imageGenError = (code && QM_IMAGE_GEN_ERROR_MESSAGES[code]) || code || "Could not build a prompt.";
      this._imageGenViewState = "error";
    }
    this._renderImageGenContent();
  },

  _renderImageGenPrompt() {
    const fragment = document.createDocumentFragment();

    const hint = document.createElement("div");
    hint.textContent =
      "Edit the prompt for this one generation if you like. This won't change your saved template in Settings.";
    Object.assign(hint.style, { fontSize: "11px", color: "var(--muted-foreground, inherit)" });

    const promptInput = QM.smallInput("textarea");
    promptInput.value = this._imageGenPrompt;
    promptInput.rows = 5;
    Object.assign(promptInput.style, { width: "100%", boxSizing: "border-box", resize: "vertical", font: "inherit" });

    const buttonRow = document.createElement("div");
    Object.assign(buttonRow.style, { display: "flex", gap: "6px" });
    const generateButton = QM.button("Generate", { bg: QM_COLOR_SUCCESS, fg: QM_COLOR_SUCCESS_FG });
    generateButton.style.flex = "1";
    generateButton.disabled = !this._imageGenPrompt.trim();
    generateButton.addEventListener("click", () => this._submitImageGenGenerate());
    const cancelButton = QM.button("Cancel", { border: true });
    cancelButton.addEventListener("click", () => this._closeImageGenModal());
    buttonRow.append(generateButton, cancelButton);

    promptInput.addEventListener("input", () => {
      this._imageGenPrompt = promptInput.value;
      generateButton.disabled = !promptInput.value.trim();
    });

    fragment.append(hint, promptInput, buttonRow);
    return fragment;
  },

  _renderImageGenLoading() {
    const node = document.createElement("div");
    node.textContent = this._imageGenLoadingLabel || "Working…";
    Object.assign(node.style, {
      fontSize: "12px",
      textAlign: "center",
      padding: "12px 0",
      color: "var(--muted-foreground, inherit)",
    });
    return node;
  },

  async _submitImageGenGenerate() {
    // Captured up front, not re-read after the (potentially slow) generation
    // call -- closing/reopening this modal for a different item, or
    // switching chats, must not silently redirect the upload below onto
    // whatever's current by then instead of what this generation was for.
    const token = this._imageGenSessionToken;
    const chatId = QM.state.chatId;
    const kind = this._imageGenKind;
    const subjectId = this._imageGenSubjectId;
    this._imageGenViewState = "loading";
    this._imageGenLoadingLabel = "Generating image…";
    this._renderImageGenContent();
    try {
      const isOutfit = kind === "outfit";
      const result = isOutfit
        ? await QM.generateOutfitPortrait(chatId, QM_OWNER_ID, subjectId, this._imageGenPrompt)
        : await QM.generateItemImage(chatId, QM_OWNER_ID, subjectId, this._imageGenPrompt);

      // Session moved on (modal closed/reopened) or the chat changed while
      // generation was in flight -- discard the result rather than upload it
      // under a subject/chat the user didn't ask for.
      if (token !== this._imageGenSessionToken || chatId !== QM.state.chatId) return;

      this._imageGenLoadingLabel = "Saving…";
      this._renderImageGenContent();
      const outcome = isOutfit
        ? await QM.state.uploadOutfitPortrait(subjectId, result.imageDataUrl)
        : await QM.state.uploadItemImage(subjectId, result.imageDataUrl, "generated");
      if (token !== this._imageGenSessionToken || chatId !== QM.state.chatId) return;
      if (!outcome) return;
      if (!outcome.ok) throw new Error(outcome.error);
      this._closeImageGenModal();
    } catch (error) {
      if (token !== this._imageGenSessionToken || chatId !== QM.state.chatId) return;
      const code = error && error.message;
      this._imageGenError =
        (code && QM_IMAGE_GEN_ERROR_MESSAGES[code]) ||
        code ||
        "Image generation failed. Try again, or use Upload instead.";
      this._imageGenViewState = "error";
      this._renderImageGenContent();
    }
  },

  _renderImageGenError() {
    const fragment = document.createDocumentFragment();
    const message = document.createElement("div");
    message.textContent = this._imageGenError || "Something went wrong.";
    Object.assign(message.style, { fontSize: "12px", color: QM_COLOR_DANGER });
    const buttonRow = document.createElement("div");
    Object.assign(buttonRow.style, { display: "flex", gap: "6px" });
    const tryAgainButton = QM.button("Try again", { border: true });
    tryAgainButton.addEventListener("click", () => {
      this._imageGenViewState = "choice";
      this._imageGenError = null;
      this._renderImageGenContent();
      this._checkImageGenConnections();
    });
    const cancelButton = QM.button("Cancel", { border: true });
    cancelButton.addEventListener("click", () => this._closeImageGenModal());
    buttonRow.append(tryAgainButton, cancelButton);
    fragment.append(message, buttonRow);
    return fragment;
  },
});

// ===== 13-pending.js =====
// Pending Item Changes: an agent change to a hidden item waiting on the user
// (server.mjs's queuePendingHiddenChange, while "Ask before agent changes to
// hidden items" is on). qmBuildPendingEntry is one entry's review card,
// shared by the popup below and the dock's own Pending Item Changes section.
// Only Accept or Keep settles an entry; closing the popup just leaves the
// rest waiting in the dock.

// pendingId -> the server's { stale, before, current, after } answer to an
// accept, or { gone: true } once the item turned out deleted; and pendingId
// -> the "Show item" box's state. Both live outside the DOM so a repaint
// (the dock and popup rebuild their cards on every state change) keeps them.
const qmPendingReviews = new Map();
const qmPendingShowChoices = new Map();

const QM_PENDING_FIELDS = [
  { key: "description", label: "Description", format: (value) => value || "(none)" },
  { key: "quantity", label: "Quantity", format: (value) => String(value) },
  { key: "location", label: "Location", format: (value) => qmLocationLabel(value) },
];

// [Field | column 1 | column 2 ...], listing only fields that differ
// between the columns. columns: [{ title, fields }].
function qmBuildPendingComparison(columns) {
  const changed = QM_PENDING_FIELDS.filter(({ key }) =>
    columns.some((column) => column.fields[key] !== columns[0].fields[key]),
  );
  if (changed.length === 0) {
    const same = QM.textNode("Nothing would change.");
    Object.assign(same.style, { margin: "0", fontSize: "11px", color: "var(--muted-foreground, currentcolor)" });
    return same;
  }
  const grid = document.createElement("div");
  Object.assign(grid.style, {
    display: "grid",
    gridTemplateColumns: `auto repeat(${columns.length}, minmax(0, 1fr))`,
    gap: "4px 8px",
    fontSize: "11px",
  });
  const cell = (text, style) => {
    const el = document.createElement("div");
    el.textContent = text;
    Object.assign(el.style, { wordBreak: "break-word", minWidth: "0", ...style });
    return el;
  };
  grid.appendChild(cell("", {}));
  for (const column of columns) grid.appendChild(cell(column.title, { fontWeight: "600" }));
  for (const field of changed) {
    grid.appendChild(cell(field.label, { color: "var(--muted-foreground, currentcolor)" }));
    for (const column of columns) {
      grid.appendChild(cell(field.format(column.fields[field.key]), { maxHeight: "84px", overflowY: "auto" }));
    }
  }
  return grid;
}

function qmBuildPendingEntry(entry) {
  const card = document.createElement("div");
  Object.assign(card.style, {
    border: "1px solid var(--border, rgba(128,128,128,0.4))",
    borderRadius: "var(--radius, 4px)",
    padding: "8px",
    display: "flex",
    flexDirection: "column",
    gap: "6px",
  });

  const title = document.createElement("div");
  title.textContent = entry.before.name;
  title.style.fontWeight = "600";
  card.appendChild(title);

  const note = (text) => {
    const line = QM.textNode(text);
    Object.assign(line.style, { margin: "0", fontSize: "11px", color: "var(--muted-foreground, currentcolor)" });
    card.appendChild(line);
  };
  const buttons = [];
  const actionButton = (label, primary, onClick) => {
    const button = primary
      ? QM.button(label)
      : QM.button(label, {
          bg: "var(--secondary, transparent)",
          fg: "var(--secondary-foreground, inherit)",
          border: true,
        });
    Object.assign(button.style, { padding: "3px 10px", fontSize: "11px" });
    button.addEventListener("click", onClick);
    buttons.push(button);
    return button;
  };

  // Ticked: the item is shown again once this is settled, whichever way.
  // Starts from the access setting, but unticked for a removal-only change.
  const showLabel = document.createElement("label");
  Object.assign(showLabel.style, {
    display: "flex",
    alignItems: "center",
    gap: "4px",
    fontSize: "11px",
    cursor: "pointer",
  });
  const showBox = document.createElement("input");
  showBox.type = "checkbox";
  showBox.checked =
    qmPendingShowChoices.get(entry.id) ?? (!entry.remove && qmAccessModeShows(QM.state.hiddenItemAccess));
  showBox.addEventListener("change", () => qmPendingShowChoices.set(entry.id, showBox.checked));
  const showText = document.createElement("span");
  showText.textContent = "Show (unhide) this item";
  showLabel.append(QM.hostControl(showBox), showText);

  const settle = async (decision, extra = {}) => {
    for (const button of buttons) button.disabled = true;
    const result = await QM.state.resolvePending(entry.id, { decision, show: showBox.checked, ...extra });
    if (result.stale || result.gone) {
      qmPendingReviews.set(entry.id, result);
      QM.state._notify();
    } else if (result.error) {
      for (const button of buttons) button.disabled = false;
    } else {
      qmPendingReviews.delete(entry.id);
      qmPendingShowChoices.delete(entry.id);
    }
  };

  const review = qmPendingReviews.get(entry.id);
  const actions = document.createElement("div");
  Object.assign(actions.style, { display: "flex", flexWrap: "wrap", gap: "6px" });

  if (review?.gone) {
    note("This item was deleted, so the agent's change can't be applied.");
    actions.append(actionButton("Dismiss", true, () => settle("keep", { show: false })));
    card.appendChild(actions);
    return card;
  }

  if (review?.stale) {
    // What "Apply" would really produce: only the fields the agent changed,
    // laid over the item as it is now (the resolve route's override).
    const applied = { ...review.current };
    for (const { key } of QM_PENDING_FIELDS) {
      if (review.after[key] !== review.before[key]) applied[key] = review.after[key];
    }
    note("This item changed after the agent suggested this. Compare, then choose.");
    card.appendChild(
      qmBuildPendingComparison([
        { title: "When suggested", fields: review.before },
        { title: "Now", fields: review.current },
        { title: "With agent's change", fields: applied },
      ]),
    );
    card.appendChild(showLabel);
    actions.append(
      actionButton("Apply the agent's change", true, () => settle("accept", { override: true })),
      actionButton("Keep current", false, () => settle("keep")),
    );
    card.appendChild(actions);
    return card;
  }

  if (entry.remove) {
    note("The agent wants to remove this hidden item.");
  } else {
    card.appendChild(
      qmBuildPendingComparison([
        { title: "Now", fields: entry.before },
        { title: "Agent's change", fields: entry.after },
      ]),
    );
  }
  if (entry.descriptionLocked && !entry.remove && entry.after.description !== entry.before.description) {
    note("Its description is locked; accepting changes it anyway.");
  }
  card.appendChild(showLabel);
  actions.append(
    actionButton("Accept changes", true, () => settle("accept")),
    actionButton("Keep old item details", false, () => settle("keep")),
  );
  card.appendChild(actions);
  return card;
}

// Opens by itself (on document.body, so it shows with the dock closed) when
// unseen pending changes arrive. Closing it marks what's left as seen, so it
// won't reopen for them; they stay in the dock's Pending Item Changes. It is
// the Engine's Modal where there is one (Engine 2.5.1 and later), whose close
// button, Escape and a press outside it close it, else its own dialog with
// the same three ways out.
QM.pendingPopup = {
  backdrop: null,
  list: null,
  chatId: null,
  // Entries this popup is showing; grows if more arrive while it's open.
  ids: new Set(),
  // Closed-on entries, so the popup can't reopen for them while the
  // markPendingSeen request is still in flight.
  deferred: new Set(),
  _escapeHandler: null,

  sync() {
    if (this.chatId !== QM.state.chatId) {
      this._remove();
      this.deferred.clear();
      this.chatId = QM.state.chatId;
    }
    const entries = QM.state.pendingHiddenChanges ?? [];
    const unseen = entries.filter((entry) => !entry.seen && !this.deferred.has(entry.id));
    if (!this.backdrop && unseen.length === 0) return;
    if (!this.backdrop) this._open();
    for (const entry of unseen) this.ids.add(entry.id);
    const shown = entries.filter((entry) => this.ids.has(entry.id));
    if (shown.length === 0) {
      this._remove();
      return;
    }
    this.list.replaceChildren(...shown.map((entry) => qmBuildPendingEntry(entry)));
  },

  close() {
    const remaining = (QM.state.pendingHiddenChanges ?? [])
      .filter((entry) => this.ids.has(entry.id) && !entry.seen)
      .map((entry) => entry.id);
    for (const id of remaining) this.deferred.add(id);
    this._remove();
    QM.state.markPendingSeen(remaining);
  },

  _open() {
    const intro = QM.textNode(
      "The agent tried to change hidden items. Closing this keeps them waiting under Pending item changes " +
        "in Quartermaster.",
    );
    Object.assign(intro.style, { margin: "0", fontSize: "11px", color: "var(--muted-foreground, currentcolor)" });

    const list = document.createElement("div");
    Object.assign(list.style, { display: "flex", flexDirection: "column", gap: "8px" });
    this.list = list;

    const content = document.createElement("div");
    Object.assign(content.style, { display: "flex", flexDirection: "column", gap: "8px", fontSize: "12px" });
    content.append(intro, list);
    const closeModal = openHostModal(
      { title: "Pending item changes", onClose: () => this.close(), width: "max-w-md" },
      content,
    );
    if (closeModal) {
      this.backdrop = { remove: closeModal };
      return;
    }

    const backdrop = document.createElement("div");
    Object.assign(backdrop.style, {
      position: "fixed",
      inset: "0",
      background: "rgba(0, 0, 0, 0.55)",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      padding: "16px",
      boxSizing: "border-box",
      zIndex: "10000",
    });
    backdrop.addEventListener("pointerdown", (event) => {
      if (event.target === backdrop) this.close();
    });

    const panel = document.createElement("div");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Pending item changes");
    Object.assign(panel.style, {
      background: "var(--card, #1c1c1c)",
      color: "var(--card-foreground, inherit)",
      border: "1px solid var(--border, rgba(128,128,128,0.3))",
      borderRadius: "var(--radius, 6px)",
      padding: "12px",
      width: "min(440px, 100%)",
      maxHeight: "100%",
      overflowY: "auto",
      boxSizing: "border-box",
      boxShadow: "0 8px 24px rgba(0, 0, 0, 0.45)",
      display: "flex",
      flexDirection: "column",
      gap: "8px",
      fontSize: "12px",
    });

    const header = document.createElement("div");
    Object.assign(header.style, { display: "flex", alignItems: "center", gap: "8px" });
    const title = document.createElement("div");
    title.textContent = "Pending item changes";
    Object.assign(title.style, { fontWeight: "600", flex: "1" });
    const closeButton = QM.button("×", { bg: "transparent", border: true, fg: "inherit" });
    closeButton.style.padding = "0 6px";
    closeButton.setAttribute("aria-label", "Decide later");
    closeButton.title = "Decide later";
    closeButton.addEventListener("click", () => this.close());
    header.append(title, closeButton);

    panel.append(header, intro, list);
    backdrop.appendChild(panel);
    document.body.appendChild(backdrop);
    this.backdrop = backdrop;
    this._escapeHandler = (event) => {
      if (event.key === "Escape") this.close();
    };
    document.addEventListener("keydown", this._escapeHandler);
  },

  _remove() {
    this.backdrop?.remove();
    this.backdrop = null;
    this.list = null;
    this.ids = new Set();
    if (this._escapeHandler) document.removeEventListener("keydown", this._escapeHandler);
    this._escapeHandler = null;
  },
};

QM.state.subscribe(() => QM.pendingPopup.sync());

// ===== 14-missing-images.js =====
// Generate missing images: one window that lists every item and saved outfit
// without an image and draws the ticked ones, one after another, with the same
// prompts, calls and saving as the window for a single image (12-image-gen.js).
// Attaches onto QM.dock (built in 10-dock.js), same cross-file pattern
// 11-wardrobe.js already uses.
//
// Nothing starts ticked: most image services charge per image, and a sheet
// fresh from Build Wardrobe can miss dozens.

// This many failures in a row end a run. What caused them (no connection, a
// refused key, no credit left) would fail every other image too.
const QM_MISSING_IMAGES_FAILURE_LIMIT = 3;

// Whether an item shows an image right now, saved or matched by name, as the
// server finds it: "has", "none", or "gone" for a deleted item. A failed check
// throws: unknown isn't missing, and that image may already be paid for.
async function qmItemImageStatus(chatId, itemId) {
  let info;
  try {
    info = await QM.itemImageInfo(chatId, QM_OWNER_ID, itemId);
  } catch (error) {
    if (error.status === 404) return "gone";
    throw error;
  }
  if (!info.file) return "none";
  // The dock can still remember it as having none, when a same-named item's
  // image was just saved or an image pack was added. The next paint loads it.
  if (QM._missingItemImageIds.delete(itemId)) QM.forgetImage(QM.itemImageUrl(chatId, QM_OWNER_ID, itemId));
  return "has";
}

// Why an image couldn't be made: what the image service said, when it said
// something. Many answer with JSON around the one sentence that matters.
function qmImageFailureReason(error) {
  if (error.name === "TypeError") return QM_IMAGE_GEN_ERROR_MESSAGES["engine-unreachable"]; // fetch got no answer
  const detail = error.body?.detail;
  if (!detail) return QM_IMAGE_GEN_ERROR_MESSAGES[error.message] || error.message;
  const sentence = /"message"\s*:\s*("(?:[^"\\]|\\.)+")/.exec(detail)?.[1];
  try {
    return sentence ? JSON.parse(sentence) : detail;
  } catch {
    return detail;
  }
}

Object.assign(QM.dock, {
  missingImagesBackdrop: null,
  // The open window's parts: { content, status, view }. Also what a check that
  // comes back late compares, to see whether its window is still the open one.
  _missingWindow: null,
  // The run going on, or finished and not seen yet: { chatId, total, started,
  // name, made, skipped, failed: [{ entry, reason }], cancelled, finished }.
  // It outlives the window and the dock, but not a change of chat
  // (_dropMissingImages).
  _missingRun: null,
  // Keys of the ticked entries, cleared when the window opens. A run unticks
  // what it made, so "Back to the list" has what's left still ticked.
  _missingTicked: new Set(),

  // Settings → Image generation, under Refresh images.
  _buildMissingImagesRow() {
    const row = document.createElement("div");
    Object.assign(row.style, { display: "flex", alignItems: "center", gap: "10px", marginTop: "6px" });
    const description = document.createElement("span");
    description.textContent = "Draw images for items and outfits that have none.";
    Object.assign(description.style, { fontSize: "11px", color: "var(--muted-foreground, inherit)", flex: "1" });
    const button = QM.button("Generate missing images…", {
      bg: "var(--secondary, transparent)",
      fg: "var(--secondary-foreground, inherit)",
      border: true,
    });
    button.addEventListener("click", () => this._openMissingImages());
    row.append(description, button);
    return row;
  },

  _openMissingImages() {
    if (this.missingImagesBackdrop) return;
    const status = document.createElement("div");
    status.setAttribute("role", "status"); // Announces each step, politely.
    status.tabIndex = -1;
    Object.assign(status.style, { fontWeight: "600", overflowWrap: "anywhere", outline: "none" });
    const view = document.createElement("div");
    Object.assign(view.style, { display: "flex", flexDirection: "column", gap: "8px", minHeight: "0" });
    // Kept within the Engine's Modal, so the list inside scrolls and the
    // buttons under it stay in reach.
    const content = document.createElement("div");
    Object.assign(content.style, {
      display: "flex",
      flexDirection: "column",
      gap: "8px",
      maxHeight: "min(calc(var(--mari-visual-viewport-height, 100dvh) * 0.9 - 110px), 46rem)",
    });
    content.append(status, view);
    this._missingWindow = { content, status, view };
    this.missingImagesBackdrop = this._openDialog({
      title: "Generate missing images",
      width: "max-w-md",
      panelWidth: "440px",
      border: QM_COLOR_SUCCESS,
      onClose: () => this._closeMissingImages(),
      children: [content],
    });
    if (this._missingRun) {
      this._showMissingRun();
      return;
    }
    this._missingTicked.clear();
    this._checkMissingImages();
  },

  // A run goes on without its window. A finished one has been seen by now.
  _closeMissingImages() {
    if (!this.missingImagesBackdrop) return;
    this.missingImagesBackdrop.remove();
    this.missingImagesBackdrop = null;
    this._missingWindow = null;
    if (this._missingRun?.finished) this._missingRun = null;
  },

  // Called by QM.state.setChat: what was listed, ticked or being drawn belongs
  // to the chat the user left.
  _dropMissingImages() {
    this._missingRun = null;
    this._missingTicked.clear();
    this._closeMissingImages();
  },

  // Replacing the view removes the control that was pressed; the focus moves on
  // inside the window instead of falling back to the page behind it.
  _setMissingView(statusText, nodes, focusNode) {
    const { content, status, view } = this._missingWindow;
    const hadFocus = content.contains(document.activeElement);
    status.textContent = statusText;
    view.replaceChildren(...nodes);
    if (hadFocus) (focusNode ?? status).focus();
  },

  _missingNote(text) {
    const note = document.createElement("div");
    note.textContent = text;
    Object.assign(note.style, { fontSize: "12px", color: "var(--muted-foreground, inherit)" });
    return note;
  },

  _missingButton(label, options, onClick) {
    const button = QM.button(label, options);
    Object.assign(button.style, { flex: "1 1 auto", minHeight: "44px" });
    button.addEventListener("click", onClick);
    return button;
  },

  _missingButtonRow(...buttons) {
    const row = document.createElement("div");
    Object.assign(row.style, { display: "flex", flexWrap: "wrap", gap: "6px", flexShrink: "0" });
    row.append(...buttons);
    return row;
  },

  _missingScrollList() {
    const list = document.createElement("div");
    list.className = "qm-desc-scroll";
    Object.assign(list.style, {
      flex: "0 1 auto",
      minHeight: "96px",
      overflowY: "auto",
      border: "1px solid var(--border, rgba(128,128,128,0.3))",
      borderRadius: "var(--radius, 4px)",
    });
    return list;
  },

  // What could be drawn, as the dock shows it: an equipped item whose slots are
  // switched off isn't shown anywhere, and a hidden one in the bag only where
  // the dock lists it outside its Hidden tab.
  _missingImageGroups() {
    const entry = (kind, subject, place = "") => ({
      kind,
      id: subject.id,
      key: `${kind}:${subject.id}`,
      name: subject.name,
      place,
      hidden: subject.hidden === true,
    });
    return [
      {
        label: "Saved outfits",
        entries: QM.state
          .sortedOutfits()
          .filter((outfit) => !outfit.portraitFile)
          .map((outfit) => entry("outfit", outfit)),
      },
      {
        label: "Equipped items",
        entries: QM.state.equippedEntries().map(({ slot, item }) => entry("item", item, QM_SLOT_LABELS[slot])),
      },
      {
        label: "Bag and stored items",
        entries: QM.state
          .bagItems()
          .filter((item) => !(item.hidden && QM.state.hiddenOnlyInHiddenTab))
          .map((item) => entry("item", item, item.location === "bag" ? "" : qmLocationLabel(item.location))),
      },
    ];
  },

  async _checkMissingImages() {
    const opened = this._missingWindow;
    const chatId = QM.state.chatId;
    this._setMissingView("Checking which images are missing…", []);
    await QM.state._reload();
    // Closed meanwhile, by the user or by a change of chat.
    if (this._missingWindow !== opened) return;
    if (!QM.state.items || QM.state.error) {
      const retry = this._missingButton("Try again", { border: true }, () => this._checkMissingImages());
      this._setMissingView("Your items and outfits could not be loaded.", [this._missingButtonRow(retry)], retry);
      return;
    }

    const groups = this._missingImageGroups();
    let unchecked = 0;
    const [connections] = await Promise.all([
      // Not known to be missing: let a run find out.
      QM.listImageConnections().catch(() => null),
      ...groups.map(async (group) => {
        const statuses = await Promise.all(
          group.entries.map((entry) =>
            entry.kind === "outfit" ? "none" : qmItemImageStatus(chatId, entry.id).catch(() => "unknown"),
          ),
        );
        unchecked += statuses.filter((status) => status === "unknown").length;
        group.entries = group.entries.filter((_entry, index) => statuses[index] === "none");
      }),
    ]);
    if (this._missingWindow !== opened) return;
    this._paint(); // Shows the images the dock didn't know about yet.
    this._showMissingList(
      groups.filter((group) => group.entries.length > 0),
      { unchecked, noConnection: connections?.length === 0 },
    );
  },

  _showMissingList(groups, { unchecked, noConnection }) {
    const entries = groups.flatMap((group) => group.entries);
    // Only what the list shows can be ticked.
    const listed = new Set(entries.map((entry) => entry.key));
    for (const key of this._missingTicked) if (!listed.has(key)) this._missingTicked.delete(key);

    const notes = [];
    if (unchecked > 0) {
      notes.push(
        this._missingNote(
          unchecked === 1
            ? "1 item could not be checked, so it is not listed. It may already have an image."
            : `${unchecked} items could not be checked, so they are not listed. They may already have an image.`,
        ),
      );
    }
    if (entries.length === 0) {
      const close = this._missingButton("Close", { border: true }, () => this._closeMissingImages());
      this._setMissingView("No images are missing.", [...notes, this._missingButtonRow(close)], close);
      return;
    }
    notes.push(
      this._missingNote(
        noConnection
          ? "Marinara has no image connection yet, so nothing can be generated."
          : "Most image services charge for every image.",
      ),
    );

    const generate = this._missingButton("", { bg: QM_COLOR_SUCCESS, fg: QM_COLOR_SUCCESS_FG }, () =>
      this._runMissingImages(entries.filter((entry) => this._missingTicked.has(entry.key))),
    );
    const painters = [];
    const paint = () => {
      for (const painter of painters) painter();
      const count = this._missingTicked.size;
      generate.textContent =
        count === 0 ? "Generate images" : count === 1 ? "Generate 1 image" : `Generate ${count} images`;
      generate.disabled = count === 0 || noConnection;
      generate.style.opacity = generate.disabled ? "0.5" : "1";
    };
    // One box for one entry, a group or everything: ticked when all of its
    // entries are, and ticking or clearing all of them. The whole row is its
    // label and its target.
    const tickRow = (rowEntries, buildText) => {
      const row = document.createElement("label");
      Object.assign(row.style, {
        display: "flex",
        alignItems: "center",
        gap: "10px",
        minHeight: "44px",
        padding: "4px 10px",
        boxSizing: "border-box",
        cursor: "pointer",
        flexShrink: "0",
      });
      const box = document.createElement("input");
      box.type = "checkbox";
      box.addEventListener("change", () => {
        for (const entry of rowEntries) this._missingTicked[box.checked ? "add" : "delete"](entry.key);
        paint();
      });
      const text = document.createElement("span");
      Object.assign(text.style, { flex: "1", minWidth: "0", overflowWrap: "anywhere" });
      const paintText = buildText(text);
      painters.push(() => {
        const ticked = rowEntries.filter((entry) => this._missingTicked.has(entry.key)).length;
        const all = ticked === rowEntries.length;
        if (box.checked !== all) box.checked = all;
        paintText?.(ticked);
      });
      row.append(QM.hostControl(box), text);
      return row;
    };
    const groupRow = (label, rowEntries) => {
      const row = tickRow(rowEntries, (text) => (ticked) => {
        text.textContent = `${label} (${ticked} of ${rowEntries.length})`;
      });
      row.style.fontWeight = "600";
      return row;
    };
    const entryRow = (entry) => {
      const row = tickRow([entry], (text) => {
        text.textContent = entry.name;
        const details = [entry.place, entry.hidden ? "Hidden" : ""].filter(Boolean).join(" · ");
        if (!details) return;
        const note = this._missingNote(details);
        note.style.fontSize = "11px";
        text.appendChild(note);
      });
      row.style.paddingLeft = "24px";
      return row;
    };

    const list = this._missingScrollList();
    for (const group of groups) {
      const section = document.createElement("div");
      section.setAttribute("role", "group");
      section.setAttribute("aria-label", group.label);
      const header = groupRow(group.label, group.entries);
      header.style.background = "color-mix(in srgb, var(--primary, #444) 12%, transparent)";
      section.append(header, ...group.entries.map(entryRow));
      list.appendChild(section);
    }
    const everything = groupRow("Everything", entries);
    paint();
    this._setMissingView(entries.length === 1 ? "1 image is missing." : `${entries.length} images are missing.`, [
      ...notes,
      everything,
      list,
      this._missingButtonRow(generate),
    ]);
  },

  // One after another, each saved before the next starts. Belongs to the chat
  // it was started in: once _dropMissingImages has let go of it, whatever
  // comes back is neither saved nor shown.
  async _runMissingImages(entries) {
    const run = {
      chatId: QM.state.chatId,
      total: entries.length,
      started: 0,
      name: "",
      made: 0,
      skipped: 0,
      failed: [],
      cancelled: false,
      finished: false,
    };
    this._missingRun = run;
    this._showMissingRun();
    let failuresInARow = 0;
    for (const entry of entries) {
      if (run.cancelled || failuresInARow === QM_MISSING_IMAGES_FAILURE_LIMIT) break;
      run.started++;
      run.name = entry.name;
      if (this._missingWindow) this._missingWindow.status.textContent = this._missingProgressText();
      let outcome;
      try {
        outcome = await this._makeMissingImage(run, entry);
      } catch (error) {
        // Deleted on the server while this dock still listed it.
        outcome = error.status === 404 ? "skipped" : "failed";
        if (outcome === "failed" && this._missingRun === run) {
          run.failed.push({ entry, reason: qmImageFailureReason(error) });
          failuresInARow++;
        }
      }
      if (this._missingRun !== run) return;
      if (outcome === "cancelled") {
        run.started--;
        break;
      }
      if (outcome === "failed") continue;
      if (outcome === "made") {
        run.made++;
        failuresInARow = 0;
      } else {
        run.skipped++;
      }
      this._missingTicked.delete(entry.key);
    }
    run.finished = true;
    if (this._missingWindow) {
      this._showMissingRun();
      return;
    }
    // Closed: say so in the corner, and keep the reasons for the next opening.
    if (run.failed.length === 0) this._missingRun = null;
    const hint = run.failed.length > 0 ? " Open Generate missing images again to see what went wrong." : "";
    qmShowToast(this._missingResultText(run) + hint, "inherit");
  },

  // "made", "skipped" (deleted, or given an image meanwhile), or "cancelled"
  // before anything was drawn. Throws when it fails.
  async _makeMissingImage(run, entry) {
    const { chatId } = run;
    const { kind, id } = entry;
    const isOutfit = kind === "outfit";
    // The file saved on it as this dock knows it, or undefined once it's deleted.
    const savedFile = () => {
      const subject = (isOutfit ? QM.state.outfits : QM.state.items)?.find((candidate) => candidate.id === id);
      return subject && ((isOutfit ? subject.portraitFile : subject.imageFile) ?? null);
    };
    const before = savedFile();
    if (before === undefined || (isOutfit && before)) return "skipped";
    // An item can show an image saved a moment ago for another of the same name.
    const showsImage = async () => {
      if (isOutfit || (await qmItemImageStatus(chatId, id)) === "none") return false;
      this._paint();
      return true;
    };
    if (await showsImage()) return "skipped";
    // An image that was drawn but not saved is kept on the entry, so Try again
    // saves it without paying twice.
    if (!entry.imageDataUrl) {
      const preview = isOutfit ? QM.outfitPortraitPromptPreview : QM.itemImagePromptPreview;
      const { prompt } = await preview(chatId, QM_OWNER_ID, id);
      if (run.cancelled || this._missingRun !== run) return "cancelled";
      const generate = isOutfit ? QM.generateOutfitPortrait : QM.generateItemImage;
      entry.imageDataUrl = (await generate(chatId, QM_OWNER_ID, id, prompt)).imageDataUrl;
    }
    // Cancel keeps this one, since it may be paid for. Another chat doesn't get
    // it, and an image the user added meanwhile isn't replaced.
    if (this._missingRun !== run) return "cancelled";
    if (savedFile() !== before || (await showsImage())) return "skipped";
    if (this._missingRun !== run) return "cancelled";
    const outcome = isOutfit
      ? await QM.state.uploadOutfitPortrait(id, entry.imageDataUrl)
      : await QM.state.uploadItemImage(id, entry.imageDataUrl, "generated");
    if (outcome && !outcome.ok) throw new Error(outcome.error);
    entry.imageDataUrl = null;
    return "made";
  },

  _missingProgressText() {
    const { cancelled, started, total, name } = this._missingRun;
    return `${cancelled ? "Stopping after " : ""}${started} of ${total}: ${name}`;
  },

  _missingResultText({ made, total }) {
    if (made < total) return `${made} of ${total} images made.`;
    return made === 1 ? "1 image made." : `${made} images made.`;
  },

  // The window's view of the run, going on or finished.
  _showMissingRun() {
    const run = this._missingRun;
    if (!run.finished) {
      const close = () => this._closeMissingImages();
      const cancel = () => {
        run.cancelled = true;
        this._showMissingRun();
      };
      const button = this._missingButton(
        run.cancelled ? "Close" : "Cancel",
        { border: true, bg: "transparent", fg: "inherit" },
        run.cancelled ? close : cancel,
      );
      const notes = run.cancelled
        ? ["This image is still saved when it arrives, because it may already be paid for."]
        : [
            "Cancel stops after this image, which is still saved when it arrives.",
            "You can close this window and open it again. The images are made meanwhile, until you switch to another chat.",
          ];
      this._setMissingView(
        this._missingProgressText(),
        [...notes.map((text) => this._missingNote(text)), this._missingButtonRow(button)],
        button,
      );
      return;
    }

    const nodes = [];
    const left = run.total - run.started;
    if (left > 0) {
      const notStarted = left === 1 ? "1 image was not started." : `${left} images were not started.`;
      nodes.push(
        this._missingNote(
          run.cancelled
            ? `You cancelled. ${notStarted}`
            : `Stopped after ${QM_MISSING_IMAGES_FAILURE_LIMIT} failures in a row. ${notStarted}`,
        ),
      );
    }
    if (run.skipped > 0) {
      nodes.push(
        this._missingNote(
          run.skipped === 1
            ? "1 was skipped, because it has an image by now or was deleted."
            : `${run.skipped} were skipped, because they have an image by now or were deleted.`,
        ),
      );
    }
    const buttons = [
      this._missingButton("Back to the list", { border: true, bg: "transparent", fg: "inherit" }, () => {
        this._missingRun = null;
        this._checkMissingImages();
      }),
      this._missingButton("Close", { border: true, bg: "transparent", fg: "inherit" }, () =>
        this._closeMissingImages(),
      ),
    ];
    if (run.failed.length > 0) {
      const heading = document.createElement("div");
      heading.textContent = "Not made:";
      const list = this._missingScrollList();
      list.tabIndex = 0; // Scrolls with the keyboard too.
      list.setAttribute("role", "list");
      for (const { entry, reason } of run.failed) {
        const row = document.createElement("div");
        row.setAttribute("role", "listitem");
        Object.assign(row.style, { padding: "6px 10px", overflowWrap: "anywhere" });
        const name = document.createElement("div");
        name.textContent = entry.name;
        name.style.fontWeight = "600";
        row.append(name, this._missingNote(reason));
        list.appendChild(row);
      }
      nodes.push(heading, list);
      const count = run.failed.length;
      buttons.unshift(
        this._missingButton(
          `Try again (${count === 1 ? "1 image" : `${count} images`})`,
          { bg: QM_COLOR_SUCCESS, fg: QM_COLOR_SUCCESS_FG },
          () => this._runMissingImages(run.failed.map((failure) => failure.entry)),
        ),
      );
    }
    // No button gets the focus: a press meant for Cancel must not start anything.
    this._setMissingView(this._missingResultText(run), [...nodes, this._missingButtonRow(...buttons)]);
  },
});

// ===== 15-panel.js =====
// Quartermaster — inline tracker-panel accordion. Renders directly into the
// tracker-panel slot's element (unlike the toolbar slot, which is just a
// launcher button for QM.dock), matching how built-in trackers show up as a
// collapsible section in the same panel: a top-level "Quartermaster" section
// containing three sub-sections (Equipped, Outfits, Inventory). A pure view
// over QM.state (05-state.js) — see 10-dock.js's header comment for why both
// views share one state module instead of each keeping their own copy.
//
// Headers are hand-built <div>/<button> structures, NOT <details>/<summary>.
// The Engine's native section header (SectionHeader in SectionControls.tsx)
// is a clickable button containing, in order, a rotating chevron span, an
// icon span, and a title span, with its own hover/focus treatment — <summary>
// has no equivalent slot for the icon and no hover styling hook that matches.
// memory-nag (MemoryNagTrackerPanel.tsx), a real capability package rendering
// into this same tracker-panel slot, independently hand-builds the identical
// chevron-frame → icon → title layout with manually-tracked collapsed state
// for the same reason — confirming this is the established pattern for
// package-supplied tracker-panel content, not just native-only.
//
// The whole DOM tree (including headers) is built ONCE and cached (this.root,
// per-section refs in this._sections) — only each section's content <div>
// gets replaceChildren() on every repaint, and expanded/collapsed state lives
// in this.expanded rather than in the DOM. Rebuilding elements from scratch on
// every equip/unequip (the first version did this with <details>) reset them
// to closed every time, since a freshly-created element has no memory of
// prior state — collapsing the whole menu on every click.
//
// Styled with the Engine's OWN tracker-panel Tailwind classes (copied
// verbatim from SectionControls.tsx / InventoryTrackerPanel.tsx /
// tracker-panel.constants.ts) instead of inline styles or guessed CSS
// variables — Tailwind compiles one CSS rule per unique class string found
// anywhere in the Engine's own source, so setting the exact same strings on
// our plain DOM elements picks up already-compiled rules and matches native
// tracker rows exactly, not an approximation of them.
const QM_TRACKER_TEXT_ROW = "text-[0.6875rem] leading-[0.875rem]";
const QM_TRACKER_TEXT_MICRO = "text-[0.625rem] leading-[0.75rem]";
const QM_TRACKER_SECTION_SHELL_CLASS =
  "relative z-10 overflow-hidden border-b border-[var(--border)] bg-[var(--tracker-panel-section-background,color-mix(in_srgb,var(--card)_5%,transparent))] shadow-[inset_0_1px_0_color-mix(in_srgb,var(--foreground)_5%,transparent)]";
// Header container: layout/border only, not interactive — mirrors
// SectionHeader's outer element in SectionControls.tsx.
const QM_TRACKER_HEADER_CLASS =
  "relative flex min-h-7 items-center gap-1 border-b border-[var(--border)]/42 px-1 py-0.5";
// The actual clickable toggle inside the header — carries the hover/focus
// treatment, copied verbatim from SectionHeader's button className.
const QM_TRACKER_TOGGLE_CLASS =
  "flex min-w-0 flex-1 items-center gap-1 self-stretch rounded-sm px-0 text-left cursor-pointer select-none transition-colors hover:bg-[var(--accent)]/18 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--border)]";
const QM_TRACKER_CHEVRON_FRAME_CLASS = "flex h-3.5 w-3 shrink-0 items-center justify-center";
const QM_TRACKER_CHEVRON_CLASS =
  "text-[color:var(--tracker-profile-icon,var(--muted-foreground))] opacity-60 transition-transform duration-150 ease-[cubic-bezier(0.16,1,0.3,1)]";
const QM_TRACKER_ICON_CLASS =
  "flex h-3.5 w-3.5 shrink-0 items-center justify-center text-[color:var(--tracker-profile-icon,var(--muted-foreground))] opacity-75";
const QM_TRACKER_TITLE_CLASS =
  "min-w-0 flex-1 truncate font-semibold uppercase tracking-[0.08em] text-[var(--foreground)]/62 " +
  QM_TRACKER_TEXT_MICRO;
// Lucide's ChevronDown path, redrawn at a fixed pixel size (not left to the
// component's own 24x24 default) so it actually fits the chevron frame —
// memory-nag's own chevron CSS does the same thing (explicit width/height on
// the icon itself) rather than relying on the frame to clip it.
const QM_TRACKER_CHEVRON_SVG =
  '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
  '<path d="m6 9 6 6 6-6"></path>' +
  "</svg>";
const QM_TRACKER_EMPTY_CLASS =
  "rounded-sm border border-dashed border-[color-mix(in_srgb,var(--tracker-inline-rule,var(--border))_38%,transparent)] px-1 py-1 text-center text-[color-mix(in_srgb,var(--tracker-inline-muted,var(--muted-foreground))_66%,transparent)] " +
  QM_TRACKER_TEXT_ROW;
const QM_TRACKER_ROW_CLASS =
  "flex min-w-0 items-center gap-1 border-b border-[var(--border)]/25 px-1 py-1 last:border-0 " + QM_TRACKER_TEXT_ROW;
const QM_TRACKER_MUTED_CLASS = "text-[var(--muted-foreground)] " + QM_TRACKER_TEXT_MICRO;

QM.panel = {
  container: null,
  unsubscribe: null,
  root: null,
  errorNode: null,
  equippedContent: null,
  outfitsContent: null,
  inventoryContent: null,
  // Collapsed by default for every section, matching the previous
  // <details>-without-`open`-attribute behavior — this rewrite changes how
  // the header looks and where state lives, not the default open/closed
  // state. Persists across repaints and container remounts (e.g. switching
  // between detached/docked tracker panel) since it lives on `this`, not
  // rebuilt with the DOM.
  expanded: { root: false, equipped: false, outfits: false, inventory: false },
  _sections: null,

  mount(container) {
    if (this.container === container) {
      this.paint();
      return;
    }
    this.unmount();
    this.container = container;
    this.root = null; // force the persistent structure to be rebuilt for the new container
    this.unsubscribe = QM.state.subscribe(() => this.paint());
    // Picks up server-side changes from the tracker agent via the Engine's
    // own generation-complete event — see QM.state.startPolling's comment.
    QM.state.startPolling();
    QM.state.ensureLoaded();
    this.paint();
  },

  unmount() {
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
      QM.state.stopPolling();
    }
    this.container = null;
    this.root = null;
  },

  paint() {
    if (!this.container) return;
    if (!this.root || !this.container.contains(this.root)) this._buildStructure();
    this._updateContent();
  },

  _buildStructure() {
    const root = document.createElement("div");
    root.className = QM_TRACKER_SECTION_SHELL_CLASS;

    const rootSection = this._buildHeader("Quartermaster", QM_ICON_SVG, "root");
    root.appendChild(rootSection.header);

    const body = document.createElement("div");
    Object.assign(body.style, { display: "flex", flexDirection: "column" });

    this.errorNode = document.createElement("div");
    this.errorNode.className = QM_TRACKER_ROW_CLASS;
    this.errorNode.style.color = QM_COLOR_DANGER;
    this.errorNode.style.display = "none";

    const equipped = this._buildSubsection("Equipped", "equipped");
    this.equippedContent = equipped.content;
    const outfits = this._buildSubsection("Outfits", "outfits");
    this.outfitsContent = outfits.content;
    const inventory = this._buildSubsection("Inventory", "inventory");
    this.inventoryContent = inventory.content;

    body.append(this.errorNode, equipped.wrapper, outfits.wrapper, inventory.wrapper);
    root.appendChild(body);

    this._sections = {
      root: { toggle: rootSection.toggle, chevron: rootSection.chevron, content: body },
      equipped: { toggle: equipped.toggle, chevron: equipped.chevron, content: equipped.content },
      outfits: { toggle: outfits.toggle, chevron: outfits.chevron, content: outfits.content },
      inventory: { toggle: inventory.toggle, chevron: inventory.chevron, content: inventory.content },
    };
    this._applyExpanded();

    this.container.replaceChildren(root);
    this.root = root;
  },

  // Hand-built replica of the native SectionHeader (SectionControls.tsx): a
  // header shell (layout/border only) containing one clickable toggle button
  // with a rotating chevron, an optional package icon, and a title — see the
  // file-level comment for why this replaces <details>/<summary>. `iconSvg`
  // is only passed for the root section: nested sub-sections aren't separate
  // packages, so they get the chevron + hover + title but no icon slot.
  _buildHeader(label, iconSvg, key) {
    const header = document.createElement("div");
    header.className = QM_TRACKER_HEADER_CLASS;

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = QM_TRACKER_TOGGLE_CLASS;

    const chevronFrame = document.createElement("span");
    chevronFrame.className = QM_TRACKER_CHEVRON_FRAME_CLASS;
    chevronFrame.setAttribute("aria-hidden", "true");
    const chevron = document.createElement("span");
    chevron.className = QM_TRACKER_CHEVRON_CLASS;
    chevron.innerHTML = QM_TRACKER_CHEVRON_SVG;
    chevronFrame.appendChild(chevron);
    toggle.appendChild(chevronFrame);

    if (iconSvg) {
      const iconSpan = document.createElement("span");
      iconSpan.className = QM_TRACKER_ICON_CLASS;
      iconSpan.setAttribute("aria-hidden", "true");
      iconSpan.innerHTML = iconSvg;
      toggle.appendChild(iconSpan);
    }

    const title = document.createElement("span");
    title.textContent = label;
    title.className = QM_TRACKER_TITLE_CLASS;
    toggle.appendChild(title);

    toggle.setAttribute("aria-label", label);
    toggle.addEventListener("click", () => this._toggleSection(key));
    header.appendChild(toggle);

    return { header, toggle, chevron };
  },

  _buildSubsection(label, key) {
    const wrapper = document.createElement("div");
    const built = this._buildHeader(label, null, key);
    const content = document.createElement("div");
    wrapper.append(built.header, content);
    return { wrapper, content, toggle: built.toggle, chevron: built.chevron };
  },

  _toggleSection(key) {
    this.expanded[key] = !this.expanded[key];
    this._applyExpanded();
  },

  _applyExpanded() {
    if (!this._sections) return;
    for (const key of Object.keys(this._sections)) {
      const { toggle, chevron, content } = this._sections[key];
      const open = this.expanded[key];
      content.style.display = open ? "" : "none";
      chevron.classList.toggle("-rotate-90", !open);
      toggle.setAttribute("aria-expanded", String(open));
    }
  },

  _updateContent() {
    if (!QM.state.chatId) {
      this.errorNode.style.display = "none";
      this.equippedContent.replaceChildren(this._empty("No active chat."));
      this.outfitsContent.replaceChildren(this._empty("No active chat."));
      this.inventoryContent.replaceChildren(this._empty("No active chat."));
      return;
    }

    if (QM.state.error) {
      this.errorNode.textContent = `Error: ${QM.state.error}`;
      this.errorNode.style.display = "";
    } else {
      this.errorNode.style.display = "none";
    }

    this.equippedContent.replaceChildren(this._buildEquipped());
    this.outfitsContent.replaceChildren(this._buildOutfits());
    this.inventoryContent.replaceChildren(this._buildInventory());
  },

  _row(children) {
    const row = document.createElement("div");
    row.className = QM_TRACKER_ROW_CLASS;
    row.append(...children);
    return row;
  },

  // Marks a hidden item/outfit, same as the dock's "Hidden" card badge.
  _hiddenTag() {
    const tag = document.createElement("span");
    tag.textContent = "Hidden";
    tag.className = "uppercase " + QM_TRACKER_MUTED_CLASS;
    tag.style.fontSize = "10px";
    return tag;
  },

  _empty(text) {
    const node = document.createElement("div");
    node.className = QM_TRACKER_EMPTY_CLASS;
    node.textContent = text;
    return node;
  },

  _buildEquipped() {
    const list = document.createElement("div");
    const entries = QM.state.equippedEntries();
    if (entries.length === 0) {
      list.appendChild(this._empty("Nothing equipped."));
      return list;
    }
    for (const { slot, item } of entries) {
      const name = document.createElement("span");
      name.textContent = item.name;
      name.style.flex = "1";

      const slotLabel = document.createElement("span");
      slotLabel.textContent = QM_SLOT_LABELS[slot];
      slotLabel.className = QM_TRACKER_MUTED_CLASS;

      const unequipButton = QM.button("Unequip", {
        bg: "var(--secondary, transparent)",
        fg: "var(--secondary-foreground, inherit)",
        border: true,
      });
      unequipButton.addEventListener("click", () => QM.state.updateItem(item.id, { location: "bag" }));

      list.appendChild(
        this._row(item.hidden ? [name, this._hiddenTag(), slotLabel, unequipButton] : [name, slotLabel, unequipButton]),
      );
    }
    return list;
  },

  _buildOutfits() {
    const list = document.createElement("div");
    const outfits = QM.state.sortedOutfits();
    if (outfits.length === 0) {
      list.appendChild(this._empty("No saved outfits yet."));
      return list;
    }
    for (const outfit of outfits) {
      const wrapper = document.createElement("div");
      wrapper.className = "border-b border-[var(--border)]/25 px-1 py-1 last:border-0";

      const topLine = document.createElement("div");
      Object.assign(topLine.style, { display: "flex", alignItems: "center", gap: "6px" });

      const name = document.createElement("span");
      name.textContent = outfit.name;
      name.style.flex = "1";
      name.className = "font-semibold " + QM_TRACKER_TEXT_ROW;

      const equipped = QM.state.activeOutfit() === outfit;
      const toggleButton = equipped
        ? QM.button("Unequip", {
            bg: "var(--secondary, transparent)",
            fg: "var(--secondary-foreground, inherit)",
            border: true,
          })
        : QM.button("Equip");
      toggleButton.addEventListener("click", () =>
        equipped ? QM.state.unequipAll() : QM.state.equipOutfit(outfit.id),
      );

      topLine.append(name);
      if (outfit.hidden) topLine.appendChild(this._hiddenTag());
      topLine.appendChild(toggleButton);

      const itemNames = QM.state.outfitItemNames(outfit);
      const itemsLine = document.createElement("div");
      itemsLine.textContent = itemNames.length > 0 ? itemNames.join(", ") : "(empty)";
      itemsLine.className = QM_TRACKER_MUTED_CLASS;

      wrapper.append(topLine, itemsLine);
      list.appendChild(wrapper);
    }
    return list;
  },

  _buildInventory() {
    const list = document.createElement("div");
    const categories = QM.state.itemsByLocationCategory();
    if (categories.length === 0) {
      list.appendChild(this._empty("Bag is empty."));
      return list;
    }
    for (const category of categories) {
      const categoryLabel = document.createElement("div");
      categoryLabel.textContent = category.label;
      categoryLabel.className = "px-1 pt-1 font-semibold uppercase tracking-[0.08em] " + QM_TRACKER_MUTED_CLASS;
      list.appendChild(categoryLabel);
      for (const item of category.items) {
        const name = document.createElement("span");
        name.textContent = item.name;
        name.style.flex = "1";
        const qty = document.createElement("span");
        qty.textContent = `×${item.quantity}`;
        qty.className = QM_TRACKER_MUTED_CLASS;
        list.appendChild(this._row(item.hidden ? [name, this._hiddenTag(), qty] : [name, qty]));
      }
    }
    return list;
  },
};

// ===== 17-kits.js =====
// Kits (0.5.0, issue #3159): saved sets of items and outfits, kept in
// Quartermaster's own data. A kit can be linked to personas and characters;
// the dock offers a played card's linked kits when it opens. Importing is
// three steps: pick what to bring, sort out what clashes, confirm the list of
// changes. See KIT_KIND in server.mjs.

const qmChatPath = (chatId) => `/inventory/${encodeURIComponent(chatId)}/${encodeURIComponent(QM_OWNER_ID)}`;
const qmJsonBody = (method, body) => ({ method, body: JSON.stringify(body ?? {}) });

QM.kits = {
  list: () => qmRequest("/kits", { method: "GET" }),
  cards: () => qmRequest("/kits/cards", { method: "GET" }),
  update: (kitId, patch) => qmRequest(`/kits/${encodeURIComponent(kitId)}`, qmJsonBody("PATCH", patch)),
  remove: (kitId) => qmRequest(`/kits/${encodeURIComponent(kitId)}`, { method: "DELETE" }),
  exportFile: (kitId) => qmRequest(`/kits/${encodeURIComponent(kitId)}/export`, { method: "GET" }),
  importFile: (file) => qmRequest("/kits/import", qmJsonBody("POST", file)),
  // body: { name, links } for a new kit or { kitId }, with itemIds, outfitIds and choices.
  save: (chatId, body) => qmRequest(`${qmChatPath(chatId)}/kits/save`, qmJsonBody("POST", body)),
  preview: (chatId, kitId) =>
    qmRequest(`${qmChatPath(chatId)}/kits/${encodeURIComponent(kitId)}/preview`, { method: "GET" }),
  apply: (chatId, kitId, choices) =>
    qmRequest(`${qmChatPath(chatId)}/kits/${encodeURIComponent(kitId)}/apply`, qmJsonBody("POST", choices)),
  undoStatus: (chatId) => qmRequest(`${qmChatPath(chatId)}/kits/undo`, { method: "GET" }),
  undo: (chatId, revision) => qmRequest(`${qmChatPath(chatId)}/kits/undo`, qmJsonBody("POST", { revision })),
  // itemIds: the items the confirmation listed; the server refuses if they changed.
  reset: (chatId, itemIds) => qmRequest(`${qmChatPath(chatId)}/reset`, qmJsonBody("POST", itemIds ? { itemIds } : {})),
  offer: (chatId) => qmRequest(`${qmChatPath(chatId)}/kits/offer`, { method: "GET" }),
  dismiss: (chatId, kitIds) => qmRequest(`${qmChatPath(chatId)}/kits/offer/dismiss`, qmJsonBody("POST", { kitIds })),
};

// What a change does, as a colour: green adds, yellow needs a choice or
// changes something, red deletes or overwrites.
// A function, so loading this file needs none of the colours yet.
const qmKitTone = (tone) => ({ add: QM_COLOR_SUCCESS, choose: QM_COLOR_WARNING, lose: QM_COLOR_DANGER })[tone];

function qmKitText(text, { bold = false, muted = false, size = "12px", color } = {}) {
  const line = document.createElement("div");
  line.textContent = text;
  Object.assign(line.style, {
    fontSize: size,
    lineHeight: "1.35",
    ...(muted && { color: "var(--muted-foreground, currentcolor)" }),
    ...(color && { color }),
    ...(bold && { fontWeight: "600" }),
  });
  return line;
}

function qmKitRow(...children) {
  const row = document.createElement("div");
  Object.assign(row.style, { display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" });
  row.append(...children.filter(Boolean));
  return row;
}

// A card; `tone` gives it a coloured left edge.
function qmKitCard(tone, ...children) {
  const box = document.createElement("div");
  Object.assign(box.style, {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    padding: "6px 8px",
    border: "1px solid var(--border, rgba(128,128,128,0.3))",
    borderRadius: "var(--radius, 6px)",
    ...(tone && { borderLeft: `4px solid ${qmKitTone(tone)}` }),
  });
  box.append(...children.filter(Boolean));
  return box;
}

// A heading with its count, coloured by tone: "New items being imported · 3".
function qmKitHeading(text, count, tone) {
  const heading = qmKitText(count === undefined ? text : `${text} · ${count}`, {
    bold: true,
    ...(tone && { color: qmKitTone(tone) }),
  });
  heading.style.marginTop = "6px";
  return heading;
}

function qmKitList(maxHeight = "30vh") {
  const list = document.createElement("div");
  Object.assign(list.style, { display: "flex", flexDirection: "column", gap: "4px", maxHeight, overflowY: "auto" });
  return list;
}

// One item on a line: a coloured dot, the name and count, then a quiet detail.
function qmKitLine(tone, text, detail = "") {
  const row = document.createElement("div");
  Object.assign(row.style, { display: "flex", gap: "6px", alignItems: "baseline", fontSize: "12px" });
  const dot = document.createElement("span");
  dot.textContent = "●";
  Object.assign(dot.style, {
    color: tone ? qmKitTone(tone) : "var(--muted-foreground, currentcolor)",
    fontSize: "9px",
  });
  const name = document.createElement("span");
  name.textContent = text;
  row.append(dot, name);
  if (detail) {
    const quiet = document.createElement("span");
    quiet.textContent = detail;
    quiet.style.color = "var(--muted-foreground, currentcolor)";
    quiet.style.fontSize = "11px";
    row.append(quiet);
  }
  return row;
}

function qmKitSelect(options, value, onChange, label) {
  const select = document.createElement("select");
  for (const [optionValue, text] of options) {
    const option = document.createElement("option");
    option.value = optionValue;
    option.textContent = text;
    select.appendChild(option);
  }
  select.value = value;
  select.addEventListener("change", () => onChange(select.value));
  return QM.hostControl(select, label);
}

// One choice from a few, one click each: ticking one unticks the others.
function qmKitPick(options, value, onChange) {
  const row = document.createElement("div");
  Object.assign(row.style, { display: "flex", flexDirection: "column", gap: "2px" });
  const boxes = [];
  for (const [optionValue, text] of options) {
    const label = document.createElement("label");
    Object.assign(label.style, {
      display: "flex",
      gap: "6px",
      alignItems: "baseline",
      fontSize: "12px",
      cursor: "pointer",
    });
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = optionValue === value;
    box.addEventListener("change", () => {
      for (const other of boxes) other.checked = other === box;
      onChange(optionValue);
    });
    boxes.push(box);
    label.append(box, document.createTextNode(text));
    row.appendChild(label);
  }
  return row;
}

function qmKitCheck(text, checked, onChange, detail = "") {
  const label = document.createElement("label");
  Object.assign(label.style, {
    display: "flex",
    gap: "6px",
    alignItems: "baseline",
    fontSize: "12px",
    cursor: "pointer",
  });
  const box = document.createElement("input");
  box.type = "checkbox";
  box.checked = checked;
  box.addEventListener("change", () => onChange(box.checked));
  const name = document.createElement("span");
  name.textContent = text;
  label.append(box, name);
  if (detail) {
    const quiet = document.createElement("span");
    quiet.textContent = detail;
    quiet.style.color = "var(--muted-foreground, currentcolor)";
    quiet.style.fontSize = "11px";
    label.append(quiet);
  }
  return label;
}

// A section that opens, for long or optional lists.
function qmKitFold(title, open, ...children) {
  const details = document.createElement("details");
  details.open = open;
  const summary = document.createElement("summary");
  summary.textContent = title;
  Object.assign(summary.style, { fontSize: "12px", cursor: "pointer", fontWeight: "600" });
  const inner = document.createElement("div");
  Object.assign(inner.style, { display: "flex", flexDirection: "column", gap: "4px", padding: "4px 0 0 14px" });
  inner.append(...children.filter(Boolean));
  details.append(summary, inner);
  return details;
}

const qmKitPrimary = (text) => QM.button(text, { bg: QM_COLOR_SUCCESS, fg: QM_COLOR_SUCCESS_FG });
const qmKitSecondary = (text) =>
  QM.button(text, { bg: "var(--secondary, transparent)", fg: "var(--secondary-foreground, inherit)", border: true });
const qmKitDanger = (text) => QM.button(text, { bg: QM_COLOR_DANGER, fg: QM_COLOR_DANGER_FG });
// The server's own rule (qmNormalizeMatchKey in server.mjs): case, spaces, - and _ ignored.
const qmKitKey = (name) =>
  String(name ?? "")
    .trim()
    .toLowerCase()
    .replace(/[-_\s]+/g, "");
const qmKitWorn = (item) => item?.location?.startsWith("equipped:");
const qmKitSlot = (location) => QM_SLOT_LABELS[location.slice("equipped:".length)] ?? location;
const qmKitPlace = (location) => (location?.startsWith("equipped:") ? `worn: ${qmKitSlot(location)}` : "Bag");
const qmKitItemText = (item) => `${item.name}${item.quantity !== 1 ? ` ×${item.quantity}` : ""}`;
const qmKitError = (error) => qmShowToast(error?.message || String(error), QM_COLOR_DANGER);
const qmKitPieces = (outfit) =>
  Object.values(outfit.slots ?? {})
    .map((snapshot) => snapshot?.name)
    .filter(Boolean);
// Chat items paired with the kit items Add to kit would update, by name in
// order ("Dagger (2)" is the second "Dagger"); server.mjs pairKitItems.
function qmKitPair(kitItems, chatItems) {
  const base = (name) => qmKitKey(String(name ?? "").replace(/ \(\d+\)$/u, ""));
  const rank = (name) => Number(/ \((\d+)\)$/u.exec(String(name ?? ""))?.[1] ?? 1);
  const queues = new Map();
  for (const kitItem of kitItems) {
    const key = base(kitItem.name);
    if (!queues.has(key)) queues.set(key, []);
    queues.get(key).push(kitItem);
  }
  for (const queue of queues.values()) queue.sort((a, b) => rank(a.name) - rank(b.name));
  const pairs = new Map();
  for (const item of chatItems) {
    const queue = queues.get(base(item.name));
    if (queue?.length) pairs.set(item.id, queue.shift());
  }
  return pairs;
}
const qmKitCount = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const qmKitFor = (kit, playerKey) =>
  Boolean(playerKey) && kit.links.some((link) => `${link.library}:${link.id}` === playerKey);

// A kit's contents: its counts, opening to the items and outfits.
function qmKitContents(kit) {
  const worn = kit.items.filter(qmKitWorn);
  const bag = kit.items.filter((item) => !qmKitWorn(item));
  return qmKitFold(
    `${qmKitCount(kit.items.length, "item")}, ${qmKitCount(kit.outfits.length, "outfit")}`,
    false,
    worn.length > 0 ? qmKitText("Equipped on import", { muted: true, size: "11px" }) : null,
    ...worn.map((item) => qmKitLine(null, qmKitItemText(item), qmKitSlot(item.location))),
    bag.length > 0 ? qmKitText("Bag", { muted: true, size: "11px" }) : null,
    ...bag.map((item) => qmKitLine(null, qmKitItemText(item))),
    kit.outfits.length > 0 ? qmKitText("Outfits", { muted: true, size: "11px" }) : null,
    ...kit.outfits.map((outfit) =>
      qmKitLine(
        null,
        outfit.name,
        [outfit.equip ? "equipped on import" : "", qmKitPieces(outfit).join(", ")].filter(Boolean).join(" · "),
      ),
    ),
  );
}

// A confirm step's list: one coloured line per change.
function qmKitChanges(sections) {
  const nodes = [];
  for (const { title, tone, lines } of sections) {
    if (lines.length === 0) continue;
    nodes.push(qmKitHeading(title, lines.length, tone));
    const list = qmKitList("22vh");
    const label = (detail) =>
      typeof detail === "string"
        ? detail.replace(/worn: ([a-z_0-9]+)/u, (match, slot) => `worn: ${QM_SLOT_LABELS[slot] ?? slot}`)
        : detail;
    list.append(...lines.map(([text, detail]) => qmKitLine(tone, text, label(detail))));
    nodes.push(list);
  }
  return nodes;
}

Object.assign(QM.dock, {
  kitsBackdrop: null,
  kitWindowBackdrop: null,
  _kitOfferChecked: null,

  _closeKits() {
    this.kitsBackdrop?.remove();
    this.kitsBackdrop = null;
    this._closeKitWindow();
  },

  _closeKitWindow() {
    this.kitWindowBackdrop?.remove();
    this.kitWindowBackdrop = null;
  },

  // A second window over the Kits list (save, editor, import, offer).
  _openKitWindow(title, children, width = "380px", onClose = null) {
    this._closeKitWindow();
    this.kitWindowBackdrop = this._openDialog({
      title,
      width: "max-w-md",
      panelWidth: width,
      onClose: () => {
        this._closeKitWindow();
        onClose?.();
      },
      children,
    });
    return this.kitWindowBackdrop;
  },

  // The Kits list: kits for who you're playing first, then the rest, and the
  // last import's undo.
  async _openKits() {
    this._closeKits();
    const container = document.createElement("div");
    Object.assign(container.style, { display: "flex", flexDirection: "column", gap: "8px" });
    container.appendChild(qmKitText("Loading kits…", { muted: true }));
    this.kitsBackdrop = this._openDialog({
      title: "Kits",
      width: "max-w-sm",
      panelWidth: "360px",
      onClose: () => this._closeKits(),
      children: [container],
    });
    const backdrop = this.kitsBackdrop;
    const chatId = QM.state.chatId;
    let kits;
    let undo = null;
    let playerKey = null;
    try {
      const [list, undoStatus, offer] = await Promise.all([
        QM.kits.list(),
        QM.kits.undoStatus(chatId).catch(() => ({ undo: null })),
        QM.kits.offer(chatId).catch(() => ({ playerKey: null })),
      ]);
      kits = list.kits;
      undo = undoStatus.undo;
      playerKey = offer.playerKey;
    } catch (error) {
      container.replaceChildren(qmKitText(error?.message || String(error), { muted: true }));
      return;
    }
    if (this.kitsBackdrop !== backdrop) return;
    const children = [];
    const undoChanges =
      undo &&
      (Object.values(undo.diff ?? {}).some((list) => Array.isArray(list) && list.length > 0) || undo.diff?.outfitOn);
    if (undo && undoChanges) {
      const undoButton = qmKitSecondary(undo.kind === "reset" ? "Undo reset…" : "Undo kit import…");
      undoButton.addEventListener("click", () => this._openKitUndo(undo));
      children.push(
        qmKitCard(
          "choose",
          qmKitText(undo.kind === "reset" ? "Last change: Reset inventory" : `Last import: ${undo.kitName}`, {
            bold: true,
          }),
          qmKitRow(undoButton),
        ),
      );
    }
    const kitCard = (kit) => {
      const importButton = qmKitPrimary("Import");
      importButton.addEventListener("click", () =>
        this._openKitImport(kit, () => this.kitsBackdrop && this._openKits()),
      );
      const editButton = qmKitSecondary("Edit");
      editButton.addEventListener("click", () => this._openKitEditor(kit));
      const exportButton = qmKitSecondary("Export");
      exportButton.addEventListener("click", async () => {
        try {
          const file = await QM.kits.exportFile(kit.id);
          const link = document.createElement("a");
          link.href = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }));
          link.download = `${kit.name.replace(/[^\w -]+/gu, "").trim() || "kit"}.qmkit.json`;
          link.click();
          setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        } catch (error) {
          qmKitError(error);
        }
      });
      const deleteButton = qmKitDanger("Delete");
      deleteButton.addEventListener("click", async () => {
        const message = `Delete the kit ${kit.name}? Chats you imported it into keep their items.`;
        if (!(await hostConfirm({ message, tone: "destructive" }))) return;
        try {
          await QM.kits.remove(kit.id);
          this._openKits();
        } catch (error) {
          qmKitError(error);
        }
      });
      return qmKitCard(
        null,
        qmKitText(kit.name, { bold: true, size: "13px" }),
        qmKitContents(kit),
        qmKitRow(importButton, editButton, exportButton, deleteButton),
      );
    };
    const mine = kits.filter((kit) => qmKitFor(kit, playerKey));
    const others = kits.filter((kit) => !qmKitFor(kit, playerKey));
    if (mine.length > 0) children.push(qmKitHeading("For this character", mine.length), ...mine.map(kitCard));
    children.push(qmKitHeading(mine.length > 0 ? "Other kits" : "Your kits", others.length));
    if (kits.length === 0) children.push(qmKitText("No kits yet. Make one from this chat's items.", { muted: true }));
    children.push(...others.map(kitCard));
    const newButton = qmKitPrimary("New kit from this chat…");
    newButton.addEventListener("click", () => this._openKitPicker({ kits }));
    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = "application/json,.json";
    fileInput.style.display = "none";
    fileInput.addEventListener("change", async () => {
      const file = fileInput.files?.[0];
      fileInput.value = "";
      if (!file) return;
      try {
        const { kit } = await QM.kits.importFile(JSON.parse(await file.text()));
        this._openKits();
        qmShowToast(`Kit ${kit.name} added.`, QM_COLOR_SUCCESS);
      } catch (error) {
        qmKitError(error instanceof SyntaxError ? new Error("That file isn't a kit.") : error);
      }
    });
    const importFileButton = qmKitSecondary("Import kit file…");
    importFileButton.addEventListener("click", () => fileInput.click());
    children.push(qmKitRow(newButton, importFileButton), fileInput);
    container.replaceChildren(...children);
  },

  // Undo kit import, with exactly what goes and what comes back.
  _openKitUndo(undo) {
    const chatId = QM.state.chatId;
    const confirm = qmKitDanger(undo.kind === "reset" ? "Undo reset" : "Undo import");
    confirm.addEventListener("click", async () => {
      confirm.disabled = true;
      const owner = this.kitWindowBackdrop;
      await QM.state._mutate(QM.kits.undo(chatId, undo.revision));
      if (QM.state.chatId !== chatId || this.kitWindowBackdrop !== owner) return;
      this._closeKitWindow();
      this._openKits();
    });
    const back = qmKitSecondary("Back");
    back.addEventListener("click", () => this._closeKitWindow());
    const diff = undo.diff;
    const equipped = [...(diff.outfitOn ? [[`Outfit: ${diff.outfitOn}`, "put back on"]] : []), ...diff.equipped];
    this._openKitWindow(undo.kind === "reset" ? "Undo reset" : `Undo ${undo.kitName}`, [
      qmKitText(
        `Puts this chat back as it was before ${undo.kind === "reset" ? "the reset" : `you imported ${undo.kitName}`}. Anything that changed since then is undone too.`,
        { muted: true },
      ),
      ...qmKitChanges([
        { title: "Deleted", tone: "lose", lines: diff.deleted },
        { title: "Changed back", tone: "choose", lines: diff.changed },
        { title: "Unequipped", tone: "choose", lines: diff.unequipped },
        { title: "Equipped", tone: "choose", lines: equipped },
        { title: "Restored", tone: "add", lines: diff.added },
      ]),
      qmKitRow(confirm, back),
    ]);
  },

  // Picks chat items and outfits for a new kit or an existing one. Nothing is
  // ticked unless `itemIds`/`outfitIds` say so (Add to kit…).
  _openKitPicker({ kits, itemIds = [], outfitIds = [], kitId = "new" }) {
    const items = QM.state.items ?? [];
    const outfits = QM.state.outfits ?? [];
    const picked = new Set([...itemIds, ...outfitIds]);
    const withItems = new Set(outfits.map((outfit) => outfit.id));
    let target = kitId;
    const nameInput = QM.smallInput("input");
    nameInput.type = "text";
    nameInput.placeholder = "Name for the new kit";
    Object.assign(nameInput.style, { width: "100%", boxSizing: "border-box", display: target === "new" ? "" : "none" });
    const targetSelect = qmKitSelect(
      [["new", "A new kit"], ...kits.map((kit) => [kit.id, `Add to ${kit.name}`])],
      target,
      (value) => {
        target = value;
        nameInput.style.display = value === "new" ? "" : "none";
      },
      "Kit",
    );
    const list = qmKitList("40vh");
    const all = [...items.map((item) => item.id), ...outfits.map((outfit) => outfit.id)];
    const toggleAll = qmKitSecondary("Select all");
    const render = () => {
      toggleAll.textContent = all.length > 0 && all.every((id) => picked.has(id)) ? "Deselect all" : "Select all";
      const tick = (id, text, detail) =>
        qmKitCheck(
          text,
          picked.has(id),
          (on) => {
            if (on) picked.add(id);
            else picked.delete(id);
            render();
          },
          detail,
        );
      const worn = items.filter(qmKitWorn);
      const bag = items.filter((item) => !qmKitWorn(item));
      const nodes = [];
      if (worn.length > 0) {
        nodes.push(
          qmKitHeading("Equipped", worn.length),
          ...worn.map((item) => tick(item.id, qmKitItemText(item), qmKitSlot(item.location))),
        );
      }
      if (bag.length > 0)
        nodes.push(qmKitHeading("Bag", bag.length), ...bag.map((item) => tick(item.id, qmKitItemText(item))));
      if (outfits.length > 0) {
        nodes.push(qmKitHeading("Outfits", outfits.length));
        for (const outfit of outfits) {
          const pieces = qmKitPieces(outfit);
          nodes.push(tick(outfit.id, outfit.name, pieces.join(", ")));
          if (picked.has(outfit.id) && pieces.length > 0) {
            const choice = qmKitSelect(
              [
                ["with", "With its items"],
                ["without", "The outfit only"],
              ],
              withItems.has(outfit.id) ? "with" : "without",
              (value) => (value === "with" ? withItems.add(outfit.id) : withItems.delete(outfit.id)),
              "Items",
            );
            choice.style.marginLeft = "22px";
            nodes.push(choice);
          }
        }
      }
      if (nodes.length === 0) nodes.push(qmKitText("This chat has no items or outfits yet.", { muted: true }));
      list.replaceChildren(...nodes);
    };
    toggleAll.addEventListener("click", () => {
      const select = !all.every((id) => picked.has(id));
      for (const id of all) {
        if (select) picked.add(id);
        else picked.delete(id);
      }
      render();
    });
    render();
    const save = qmKitPrimary("Save");
    save.addEventListener("click", async () => {
      const chosenItems = new Set(items.filter((item) => picked.has(item.id)).map((item) => item.id));
      const chosenOutfits = outfits.filter((outfit) => picked.has(outfit.id));
      // An outfit saved with its items brings the chat items it holds.
      for (const outfit of chosenOutfits) {
        if (!withItems.has(outfit.id)) continue;
        for (const snapshot of Object.values(outfit.slots ?? {})) {
          const match =
            items.find((item) => item.id === snapshot?.itemId) ??
            items.find((item) => qmKitKey(item.name) === qmKitKey(snapshot?.name));
          if (match) chosenItems.add(match.id);
        }
      }
      if (chosenItems.size === 0 && chosenOutfits.length === 0) {
        return qmShowToast("Tick at least one item or outfit.", QM_COLOR_WARNING);
      }
      const body = { itemIds: [...chosenItems], outfitIds: chosenOutfits.map((outfit) => outfit.id) };
      if (target === "new") {
        body.name = nameInput.value.trim();
        if (!body.name) return qmShowToast("Give the kit a name.", QM_COLOR_WARNING);
        return this._saveKitItems(body, true);
      }
      body.kitId = target;
      this._resolveKitAdd(
        kits.find((candidate) => candidate.id === target),
        body,
        items,
        outfits,
      );
    });
    const title = itemIds.length + outfitIds.length === 0 && target === "new" ? "New kit" : "Add to kit";
    this._openKitWindow(title, [targetSelect, nameInput, qmKitRow(toggleAll), list, save]);
  },

  // Adding to a kit that already has some of these by name: what to keep.
  // Exact matches need no choice.
  _resolveKitAdd(kit, body, items, outfits) {
    const choices = {};
    const rows = [];
    const options = [
      ["chat", "Use this chat's (overwrites the kit's)"],
      ["kit", "Keep the kit's"],
      ["both", "Keep both"],
    ];
    const pairs = qmKitPair(
      kit.items,
      items.filter((item) => body.itemIds.includes(item.id)),
    );
    for (const id of body.itemIds) {
      const item = items.find((candidate) => candidate.id === id);
      const existing = pairs.get(id);
      if (!existing) continue;
      const same =
        existing.description === (item.description ?? "") &&
        existing.quantity === item.quantity &&
        // A saved picture here that the kit lacks needs a choice; a picture shown by
        // name match has no imageFile, so its absence here proves nothing.
        !(item.imageFile && !existing.imageFile) &&
        (existing.defaultSlot ?? null) === (item.defaultSlot ?? null) &&
        existing.location === item.location;
      choices[id] = same ? "kit" : "chat";
      if (same) continue;
      rows.push(
        qmKitCard(
          "choose",
          qmKitText(item.name, { bold: true }),
          qmKitLine(
            "lose",
            `Kit: ${qmKitItemText(existing)}`,
            `${qmKitPlace(existing.location)}${existing.description ? ` · ${existing.description}` : ""}`,
          ),
          qmKitLine(
            "add",
            `This chat: ${qmKitItemText(item)}`,
            `${qmKitPlace(item.location)}${item.description ? ` · ${item.description}` : ""}`,
          ),
          qmKitPick(options, "chat", (value) => (choices[id] = value)),
        ),
      );
    }
    for (const id of body.outfitIds) {
      const outfit = outfits.find((candidate) => candidate.id === id);
      if (!kit.outfits.some((candidate) => qmKitKey(candidate.name) === qmKitKey(outfit.name))) continue;
      choices[id] = "chat";
      rows.push(
        qmKitCard(
          "choose",
          qmKitText(`Outfit: ${outfit.name}`, { bold: true }),
          qmKitText("The kit has an outfit with this name.", { muted: true, size: "11px" }),
          qmKitPick(options, "chat", (value) => (choices[id] = value)),
        ),
      );
    }
    body.choices = choices;
    if (rows.length === 0) return this._saveKitItems(body, false);
    const save = qmKitPrimary(`Save to ${kit.name}`);
    save.addEventListener("click", () => this._saveKitItems(body, false));
    const cancel = qmKitSecondary("Cancel");
    cancel.addEventListener("click", () => this._closeKitWindow());
    this._openKitWindow(`Add to ${kit.name}`, [
      qmKitText(
        `${kit.name} already has ${rows.length === 1 ? "one of these" : `${rows.length} of these`}, with different details.`,
      ),
      ...rows,
      qmKitRow(save, cancel),
    ]);
  },

  async _saveKitItems(body, openEditor) {
    const chatId = QM.state.chatId;
    const owner = this.kitWindowBackdrop;
    try {
      const { kit } = await QM.kits.save(chatId, body);
      if (QM.state.chatId !== chatId || this.kitWindowBackdrop !== owner) return;
      this._closeKitWindow();
      if (openEditor) return this._openKitEditor(kit);
      qmShowToast(`Saved to ${kit.name}.`, QM_COLOR_SUCCESS);
      if (this.kitsBackdrop) this._openKits();
    } catch (error) {
      qmKitError(error);
    }
  },

  // Add to kit… from an item's or outfit's ⋯ menu.
  async _openAddToKit(ids) {
    const chatId = QM.state.chatId;
    let kits;
    try {
      kits = (await QM.kits.list()).kits;
    } catch (error) {
      return qmKitError(error);
    }
    if (QM.state.chatId !== chatId || !this.isOpenFlag) return;
    this._openKitPicker({ kits, ...ids, kitId: kits[0]?.id ?? "new" });
  },

  // Name, who it's for, its items (each in the Bag or equipped on import) and
  // outfits (each equipped on import or not).
  async _openKitEditor(kit) {
    const draft = {
      name: kit.name,
      links: kit.links.map((link) => ({ ...link })),
      items: kit.items.map((item) => ({ ...item })),
      outfits: kit.outfits.map((outfit) => ({ ...outfit })),
    };
    const body = document.createElement("div");
    Object.assign(body.style, { display: "flex", flexDirection: "column", gap: "8px" });
    body.appendChild(qmKitText("Loading…", { muted: true }));
    const backdrop = this._openKitWindow(`Edit ${kit.name}`, [body], "400px");
    let cards = { personas: [], characters: [] };
    try {
      cards = await QM.kits.cards();
    } catch (error) {
      qmKitError(error);
    }
    if (this.kitWindowBackdrop !== backdrop) return;
    let filter = "";
    const render = () => {
      const nameInput = QM.smallInput("input");
      nameInput.type = "text";
      nameInput.value = draft.name;
      Object.assign(nameInput.style, { width: "100%", boxSizing: "border-box" });
      nameInput.addEventListener("input", () => (draft.name = nameInput.value));

      const search = QM.smallInput("input");
      search.type = "text";
      search.placeholder = "Search…";
      search.value = filter;
      Object.assign(search.style, { width: "100%", boxSizing: "border-box" });
      const cardList = qmKitList("24vh");
      const linked = (card) => draft.links.some((link) => link.id === card.id && link.library === card.library);
      const paintCards = () => {
        const nodes = [];
        for (const [heading, list] of [
          ["Personas", cards.personas],
          ["Characters", cards.characters],
        ]) {
          const shown = list.filter((card) => !filter || card.name.toLowerCase().includes(filter.toLowerCase()));
          if (shown.length === 0) continue;
          nodes.push(qmKitText(heading, { muted: true, size: "11px" }));
          for (const card of shown) {
            const label = document.createElement("label");
            Object.assign(label.style, {
              display: "flex",
              gap: "8px",
              alignItems: "center",
              fontSize: "12px",
              cursor: "pointer",
              padding: "2px 0",
            });
            const box = document.createElement("input");
            box.type = "checkbox";
            box.checked = linked(card);
            box.addEventListener("change", () => {
              draft.links = draft.links.filter((link) => !(link.id === card.id && link.library === card.library));
              if (box.checked) draft.links.push({ id: card.id, library: card.library });
            });
            const avatar = document.createElement(card.avatar ? "img" : "span");
            Object.assign(avatar.style, {
              width: "28px",
              height: "28px",
              borderRadius: "50%",
              objectFit: "cover",
              flexShrink: "0",
              background: "var(--muted, rgba(128,128,128,0.2))",
            });
            if (card.avatar) {
              avatar.alt = "";
              avatar.src = card.avatar;
            }
            label.append(box, avatar, document.createTextNode(card.name));
            nodes.push(label);
          }
        }
        cardList.replaceChildren(...(nodes.length > 0 ? nodes : [qmKitText("No one found.", { muted: true })]));
      };
      search.addEventListener("input", () => {
        filter = search.value;
        paintCards();
      });
      paintCards();

      const slots = QM_EQUIP_SLOTS.map((slot) => [`equipped:${slot}`, QM_SLOT_LABELS[slot] ?? slot]);
      const itemCard = (item) => {
        const name = QM.smallInput("input");
        name.type = "text";
        name.value = item.name;
        name.placeholder = "Name";
        name.style.flex = "1";
        name.addEventListener("input", () => (item.name = name.value));
        const quantity = QM.smallInput("input");
        quantity.type = "number";
        quantity.min = "0";
        quantity.value = String(item.quantity ?? 1);
        quantity.title = "Quantity";
        quantity.style.width = "60px";
        quantity.addEventListener("input", () => (item.quantity = Number(quantity.value)));
        const remove = qmKitDanger("×");
        remove.title = "Remove from the kit";
        remove.addEventListener("click", () => {
          draft.items.splice(draft.items.indexOf(item), 1);
          render();
        });
        const description = QM.smallInput("input");
        description.type = "text";
        description.placeholder = "Description";
        description.value = item.description ?? "";
        description.addEventListener("input", () => (item.description = description.value));
        const slotFor = () =>
          qmKitWorn(item) ? item.location : item.defaultSlot ? `equipped:${item.defaultSlot}` : slots[0][0];
        const equip = qmKitCheck("Equip on import", qmKitWorn(item), (on) => {
          item.location = on ? slotFor() : "bag";
          render();
        });
        const slot = qmKitWorn(item)
          ? qmKitSelect(slots, item.location, (value) => (item.location = value), "Slot")
          : null;
        return qmKitCard(null, qmKitRow(name, quantity, remove), description, qmKitRow(equip, slot));
      };
      const worn = draft.items.filter(qmKitWorn);
      const bag = draft.items.filter((item) => !qmKitWorn(item));
      const addItem = qmKitSecondary("Add item");
      addItem.addEventListener("click", () => {
        draft.items.push({ name: "", description: "", quantity: 1, location: "bag", favorite: false });
        render();
      });
      const outfitCards = draft.outfits.map((outfit) => {
        const remove = qmKitDanger("×");
        remove.title = "Remove from the kit";
        remove.addEventListener("click", () => {
          draft.outfits.splice(draft.outfits.indexOf(outfit), 1);
          render();
        });
        const name = QM.smallInput("input");
        name.type = "text";
        name.value = outfit.name;
        name.style.flex = "1";
        name.addEventListener("input", () => (outfit.name = name.value));
        const equip = qmKitCheck("Equip on import", outfit.equip === true, (on) => {
          for (const other of draft.outfits) other.equip = false;
          outfit.equip = on;
          render();
        });
        const pieces = qmKitPieces(outfit);
        return qmKitCard(
          null,
          qmKitRow(name, remove),
          qmKitText(pieces.length > 0 ? pieces.join(", ") : "No items", { muted: true, size: "11px" }),
          equip,
        );
      });
      const save = qmKitPrimary("Save kit");
      save.addEventListener("click", async () => {
        if (!draft.name.trim()) return qmShowToast("Give the kit a name.", QM_COLOR_WARNING);
        if (draft.items.some((item) => !item.name.trim()))
          return qmShowToast("Every item needs a name.", QM_COLOR_WARNING);
        save.disabled = true;
        try {
          await QM.kits.update(kit.id, { ...draft, revision: kit.revision });
          if (this.kitWindowBackdrop !== backdrop) return;
          this._closeKitWindow();
          if (this.kitsBackdrop) this._openKits();
          else qmShowToast(`Kit ${draft.name} saved.`, QM_COLOR_SUCCESS);
        } catch (error) {
          save.disabled = false;
          qmKitError(error);
          if (error?.status === 409) {
            this._closeKitWindow();
            this._openKits();
          }
        }
      });
      body.replaceChildren(
        qmKitHeading("Name"),
        nameInput,
        qmKitFold(
          "Offer this kit to",
          draft.links.length === 0,
          qmKitText("The dock offers this kit when you play one of them.", { muted: true, size: "11px" }),
          search,
          cardList,
        ),
        ...(worn.length > 0 ? [qmKitHeading("Equipped on import", worn.length), ...worn.map(itemCard)] : []),
        qmKitHeading("Bag", bag.length),
        ...bag.map(itemCard),
        addItem,
        ...(outfitCards.length > 0 ? [qmKitHeading("Outfits", outfitCards.length), ...outfitCards] : []),
        qmKitText("Only one outfit can equip on import.", {
          muted: true,
          size: "11px",
        }),
        save,
      );
    };
    render();
  },

  // Importing, in three steps in one window: pick, sort out, confirm.
  // `onDone` runs when the window closes (the offer's next kit).
  async _openKitImport(kit, onDone = null) {
    const chatId = QM.state.chatId;
    const body = document.createElement("div");
    Object.assign(body.style, { display: "flex", flexDirection: "column", gap: "6px" });
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      onDone?.();
    };
    const dialog = this._openKitWindow(`Import ${kit.name}`, [body], "420px", finish);
    body.appendChild(qmKitText("Loading the kit…", { muted: true }));
    let preview;
    try {
      preview = await QM.kits.preview(chatId, kit.id);
    } catch (error) {
      body.replaceChildren(qmKitText(error?.message || String(error), { muted: true }));
      return;
    }
    if (this.kitWindowBackdrop !== dialog || QM.state.chatId !== chatId) return;
    let chatItems = preview.items ?? QM.state.items ?? [];
    let chatOutfits = preview.outfits ?? QM.state.outfits ?? [];
    const reload = async () => {
      const fresh = await QM.kits.preview(chatId, kit.id);
      preview = fresh;
      chatItems = fresh.items ?? chatItems;
      chatOutfits = fresh.outfits ?? chatOutfits;
    };
    const chatItem = (id) => chatItems.find((item) => item.id === id);
    const kitItem = (id) => preview.kit.items.find((item) => item.id === id);
    const empty = chatItems.length === 0 && chatOutfits.length === 0;
    const close = () => {
      this._closeKitWindow();
      finish();
    };
    const cancel = () => {
      const button = qmKitSecondary("Cancel");
      button.addEventListener("click", close);
      return button;
    };
    const picked = new Set([
      ...preview.kit.items.map((item) => item.id),
      ...preview.kit.outfits.map((outfit) => outfit.id),
    ]);
    const choices = { items: {}, slots: {}, outfits: {} };
    const remove = new Set();
    const removeOutfits = new Set();

    // Step 1: what to bring in. Everything is ticked.
    const pickStep = () => {
      const allIds = [...preview.kit.items.map((item) => item.id), ...preview.kit.outfits.map((outfit) => outfit.id)];
      const toggle = qmKitSecondary(allIds.every((id) => picked.has(id)) ? "Deselect all" : "Select all");
      toggle.addEventListener("click", () => {
        const select = !allIds.every((id) => picked.has(id));
        for (const id of allIds) {
          if (select) picked.add(id);
          else picked.delete(id);
        }
        pickStep();
      });
      const tick = (id, text, detail) =>
        qmKitCheck(
          text,
          picked.has(id),
          (on) => {
            if (on) picked.add(id);
            else picked.delete(id);
            pickStep();
          },
          detail,
        );
      const worn = preview.kit.items.filter(qmKitWorn);
      const bag = preview.kit.items.filter((item) => !qmKitWorn(item));
      const list = qmKitList("44vh");
      if (worn.length > 0) {
        list.append(
          qmKitHeading("Equipped on import", worn.length),
          ...worn.map((item) => tick(item.id, qmKitItemText(item), qmKitSlot(item.location))),
        );
      }
      if (bag.length > 0)
        list.append(qmKitHeading("Bag", bag.length), ...bag.map((item) => tick(item.id, qmKitItemText(item))));
      if (preview.kit.outfits.length > 0) {
        list.append(
          qmKitHeading("Outfits", preview.kit.outfits.length),
          ...preview.kit.outfits.map((outfit) =>
            tick(
              outfit.id,
              outfit.name,
              [outfit.equip ? "equipped on import" : "", qmKitPieces(outfit).join(", ")].filter(Boolean).join(" · "),
            ),
          ),
        );
      }
      if (preview.kit.items.length === 0 && preview.kit.outfits.length === 0)
        list.append(qmKitText("This kit is empty.", { muted: true }));
      const merge = qmKitPrimary(empty ? "Import" : "Merge");
      merge.disabled = picked.size === 0;
      merge.addEventListener("click", () => confirmStep("merge", pickStep));
      const review = qmKitSecondary("Review");
      review.disabled = picked.size === 0;
      review.addEventListener("click", async () => {
        await reload().catch(() => {});
        if (this.kitWindowBackdrop === dialog) sortStep();
      });
      body.replaceChildren(
        ...[
          qmKitHeading("Select the items you want to import"),
          qmKitRow(toggle),
          list,
          qmKitText(
            empty
              ? "The next screen lists every change before anything changes."
              : "Merge keeps this chat's version of any conflict. Conflicts and every change show on the next screen, before anything changes. Review lets you choose for each conflict.",
            { muted: true, size: "11px" },
          ),
          qmKitRow(merge, empty ? null : review, cancel()),
        ].filter(Boolean),
      );
    };

    // The plan for the ticked part of the kit.
    const pieceIds = () => {
      const names = new Set(
        preview.kit.outfits
          .filter((outfit) => outfit.equip && picked.has(outfit.id))
          .flatMap((outfit) => qmKitPieces(outfit).map(qmKitKey)),
      );
      return new Set(preview.kit.items.filter((item) => names.has(qmKitKey(item.name))).map((item) => item.id));
    };
    const plan = () => ({
      items: preview.plan.items.filter((entry) => picked.has(entry.kitItemId) || pieceIds().has(entry.kitItemId)),
      // An outfit that goes on takes everything off first, so nothing clashes then.
      slots: preview.plan.outfits.some(
        (entry) =>
          (entry.status !== "conflict" ||
            removeOutfits.has(entry.outfitId) ||
            (choices.outfits[entry.kitOutfitId] ?? "current") !== "current") &&
          picked.has(entry.kitOutfitId) &&
          preview.kit.outfits.find((outfit) => outfit.id === entry.kitOutfitId)?.equip,
      )
        ? []
        : preview.plan.slots.filter((entry) => picked.has(entry.kitItemId)),
      outfits: preview.plan.outfits.filter((entry) => picked.has(entry.kitOutfitId)),
    });

    // Step 2: what clashes, and what to delete.
    const sortStep = () => {
      const { items, slots, outfits } = plan();
      const nodes = [];
      const added = items.filter((entry) => entry.status === "new");
      const same = items.filter((entry) => entry.status === "same");
      const conflicts = items.filter((entry) => entry.status === "conflict");
      if (added.length > 0) {
        nodes.push(qmKitHeading("New items being imported", added.length, "add"));
        const list = qmKitList("20vh");
        list.append(
          ...added.map((entry) =>
            qmKitLine("add", qmKitItemText(kitItem(entry.kitItemId)), qmKitPlace(kitItem(entry.kitItemId).location)),
          ),
        );
        nodes.push(list);
      }
      if (same.length > 0) {
        nodes.push(
          qmKitText(`${qmKitCount(same.length, "item")} already here exactly the same: skipped.`, {
            muted: true,
            size: "11px",
          }),
        );
      }
      const itemOptions = [
        ["current", "Keep this chat's"],
        ["kit", "Use the kit's (overwrites this chat's)"],
        ["both", "Keep both"],
      ];
      if (conflicts.length > 0) {
        nodes.push(qmKitHeading("Conflicts with items already here", conflicts.length, "choose"));
        for (const entry of conflicts) {
          const fromKit = kitItem(entry.kitItemId);
          const current = chatItem(entry.itemId);
          nodes.push(
            qmKitCard(
              "choose",
              qmKitText(fromKit.name, { bold: true }),
              qmKitLine(
                null,
                `This chat: ${current ? qmKitItemText(current) : "?"}`,
                current
                  ? `${qmKitPlace(current.location)}${current.description ? ` · ${current.description}` : ""}`
                  : "",
              ),
              qmKitLine(
                null,
                `Kit: ${qmKitItemText(fromKit)}`,
                `${qmKitPlace(fromKit.location)}${fromKit.description ? ` · ${fromKit.description}` : ""}`,
              ),
              qmKitPick(
                itemOptions,
                choices.items[entry.kitItemId] ?? "current",
                (value) => (choices.items[entry.kitItemId] = value),
              ),
            ),
          );
        }
      }
      if (slots.length > 0) {
        nodes.push(qmKitHeading("Conflicts with currently equipped gear", slots.length, "choose"));
        for (const entry of slots) {
          const label = QM_SLOT_LABELS[entry.slot] ?? entry.slot;
          nodes.push(
            qmKitCard(
              "choose",
              qmKitText(label, { bold: true }),
              qmKitLine(null, `Worn now: ${chatItem(entry.itemId)?.name ?? "?"}`),
              qmKitLine(null, `Kit: ${kitItem(entry.kitItemId)?.name ?? "?"}`),
              qmKitPick(
                [
                  ["current", "Keep what's worn (the kit's goes to the Bag)"],
                  ["kit", "Wear the kit's (what's worn goes to the Bag)"],
                ],
                choices.slots[entry.slot] ?? "current",
                (value) => (choices.slots[entry.slot] = value),
              ),
            ),
          );
        }
      }
      const outfitOptions = [
        ["current", "Keep this chat's"],
        ["kit", "Use the kit's (overwrites this chat's)"],
        ["both", "Keep both"],
      ];
      const newOutfits = outfits.filter((entry) => entry.status === "new");
      const differentOutfits = outfits.filter((entry) => entry.status === "conflict");
      const kitOutfit = (id) => preview.kit.outfits.find((outfit) => outfit.id === id);
      if (newOutfits.length > 0) {
        nodes.push(qmKitHeading("New outfits being imported", newOutfits.length, "add"));
        for (const entry of newOutfits) {
          const outfit = kitOutfit(entry.kitOutfitId);
          nodes.push(
            qmKitLine(
              "add",
              outfit.name,
              [outfit.equip ? "equipped on import" : "", qmKitPieces(outfit).join(", ")].filter(Boolean).join(" · "),
            ),
          );
        }
      }
      if (differentOutfits.length > 0) {
        nodes.push(qmKitHeading("Conflicts with outfits already here", differentOutfits.length, "choose"));
        for (const entry of differentOutfits) {
          const outfit = kitOutfit(entry.kitOutfitId);
          nodes.push(
            qmKitCard(
              "choose",
              qmKitText(outfit.name, { bold: true }),
              qmKitText(qmKitPieces(outfit).join(", ") || "No items", { muted: true, size: "11px" }),
              qmKitPick(
                outfitOptions,
                choices.outfits[entry.kitOutfitId] ?? "current",
                (value) => (choices.outfits[entry.kitOutfitId] = value),
              ),
            ),
          );
        }
      }
      // Deleting, apart and closed until opened.
      const deletable = [
        ...chatItems.map((item) =>
          qmKitCheck(
            qmKitItemText(item),
            remove.has(item.id),
            (on) => (on ? remove.add(item.id) : remove.delete(item.id)),
            qmKitPlace(item.location),
          ),
        ),
        ...chatOutfits.map((outfit) =>
          qmKitCheck(`Outfit: ${outfit.name}`, removeOutfits.has(outfit.id), (on) =>
            on ? removeOutfits.add(outfit.id) : removeOutfits.delete(outfit.id),
          ),
        ),
      ];
      const deleteList = qmKitList("22vh");
      deleteList.append(...deletable);
      nodes.push(
        qmKitFold(
          "Select items you want deleted from the current inventory",
          remove.size + removeOutfits.size > 0,
          deleteList,
        ),
      );
      const review = qmKitPrimary("Merge");
      review.addEventListener("click", () => confirmStep("merge", sortStep));
      const replace = qmKitDanger("Replace entire inventory…");
      replace.addEventListener("click", () => confirmStep("replace", sortStep));
      const back = qmKitSecondary("Back");
      back.addEventListener("click", pickStep);
      body.replaceChildren(...nodes, qmKitRow(review, replace), qmKitRow(back, cancel()));
    };

    // Step 3: exactly what changes, before anything does.
    const reviewButton = () => {
      const button = qmKitSecondary("Review conflicts");
      button.addEventListener("click", sortStep);
      return button;
    };
    const confirmStep = async (mode, back) => {
      try {
        await reload();
      } catch (error) {
        body.replaceChildren(qmKitText(error?.message || String(error), { muted: true }));
        return;
      }
      if (this.kitWindowBackdrop !== dialog) return;
      const request = () => ({
        ...choices,
        mode,
        only: {
          items: preview.kit.items.filter((item) => picked.has(item.id)).map((item) => item.id),
          outfits: preview.kit.outfits.filter((outfit) => picked.has(outfit.id)).map((outfit) => outfit.id),
        },
        remove: [...remove],
        removeOutfits: [...removeOutfits],
      });
      // The choices as they are now: the import applies exactly this.
      const frozen = structuredClone(request());
      body.replaceChildren(qmKitText("Working out the changes…", { muted: true }));
      let diff;
      let revision;
      let kitRevision;
      try {
        ({ diff, revision, kitRevision } = await QM.kits.apply(chatId, kit.id, { ...frozen, dryRun: true }));
      } catch (error) {
        body.replaceChildren(qmKitText(error?.message || String(error), { muted: true }));
        return;
      }
      if (this.kitWindowBackdrop !== dialog) return;
      // What the defaults kept, and what's skipped, from the plan.
      const { items } = plan();
      const kept = [];
      const skipped = [];
      if (mode !== "replace") {
        for (const entry of plan().slots) {
          if ((choices.slots[entry.slot] ?? "current") === "current" && !remove.has(entry.itemId)) {
            kept.push([
              chatItem(entry.itemId)?.name ?? "?",
              `stays worn; the kit's ${kitItem(entry.kitItemId)?.name ?? "?"} goes to the Bag`,
            ]);
          }
        }
        for (const entry of plan().outfits) {
          const outfit = preview.kit.outfits.find((candidate) => candidate.id === entry.kitOutfitId);
          if (
            entry.status === "same" &&
            !removeOutfits.has(entry.outfitId) &&
            qmKitKey(outfit?.name) !== qmKitKey(diff.outfitOn)
          )
            skipped.push([`Outfit: ${outfit?.name}`]);
          if (
            entry.status === "conflict" &&
            !removeOutfits.has(entry.outfitId) &&
            (choices.outfits[entry.kitOutfitId] ?? "current") === "current"
          ) {
            kept.push([`Outfit: ${outfit?.name}`, "this chat's version kept"]);
          }
        }
        for (const entry of items) {
          const name = qmKitItemText(kitItem(entry.kitItemId));
          const moved = [...diff.equipped, ...diff.unequipped].some(([line]) => qmKitKey(line) === qmKitKey(name));
          if (entry.status === "same" && !remove.has(entry.itemId) && !moved) skipped.push([name]);
          if (
            entry.status === "conflict" &&
            !remove.has(entry.itemId) &&
            (choices.items[entry.kitItemId] ?? "current") === "current"
          ) {
            kept.push([name, "this chat's version kept"]);
          }
        }
      }
      const equipped = [
        ...(diff.outfitOn ? [[`Outfit: ${diff.outfitOn}`, "This kit equips this outfit."]] : []),
        ...diff.equipped,
      ];
      const nothing =
        ["added", "deleted", "changed", "equipped", "unequipped"].every((key) => diff[key].length === 0) &&
        !diff.outfitOn;
      const go = (mode === "replace" ? qmKitDanger : qmKitPrimary)(mode === "replace" ? "Replace inventory" : "Import");
      go.disabled = nothing;
      go.addEventListener("click", async () => {
        go.disabled = true;
        const outcome = await QM.state._mutate(QM.kits.apply(chatId, kit.id, { ...frozen, revision, kitRevision }));
        if (!outcome?.ok) {
          // The chat changed since the list was made: make it again.
          if (/changed since/u.test(outcome?.error ?? "") && this.kitWindowBackdrop === dialog)
            return confirmStep(mode, back);
          go.disabled = false;
          return;
        }
        if (this.kitWindowBackdrop !== dialog) return;
        const done = qmKitPrimary("Close");
        done.addEventListener("click", close);
        body.replaceChildren(
          qmKitText(`Imported ${kit.name}.`, { bold: true }),
          qmKitText("To undo it, open Kits… and choose Undo kit import.", { muted: true, size: "11px" }),
          qmKitRow(done),
        );
      });
      const backButton = qmKitSecondary("Back");
      backButton.addEventListener("click", back ?? pickStep);
      body.replaceChildren(
        qmKitHeading(mode === "replace" ? "Replace this chat's inventory" : "Confirm the import"),
        ...(nothing && kept.length === 0
          ? [qmKitText("Nothing to change: this chat already has everything you picked.", { muted: true })]
          : [
              ...(nothing ? [qmKitText("Nothing changes unless you review the conflicts.", { muted: true })] : []),
              ...qmKitChanges([
                { title: "Deleted", tone: "lose", lines: diff.deleted },
                { title: "Overwritten", tone: "lose", lines: diff.changed },
                { title: "Conflicts (this chat's version kept)", tone: "choose", lines: kept },
                { title: "Unequipped", tone: "choose", lines: diff.unequipped },
                { title: "Equipped", tone: "choose", lines: equipped },
                { title: "Added", tone: "add", lines: diff.added },
                { title: "Skipped (already here, exactly the same)", tone: null, lines: skipped },
              ]),
            ]),
        qmKitRow(go, mode === "merge" && back === pickStep && kept.length > 0 ? reviewButton() : null, backButton),
      );
    };

    pickStep();
  },

  // When the dock opens in a chat: a notice if who you play changed while the
  // chat has items, then the kits for this character, one card each.
  async _maybeOfferKits() {
    const chatId = QM.state.chatId;
    if (!chatId || this._kitOfferChecked === chatId) return;
    // After a failed load, wait a little before the next paint tries again.
    const failed = this._kitOfferFailed;
    if (failed && failed.chatId === chatId && Date.now() - failed.at < 30000) return;
    this._kitOfferChecked = chatId;
    // A chat switch or close starts a new check; an older one's answer is ignored.
    const token = (this._kitOfferToken = (this._kitOfferToken ?? 0) + 1);
    const stale = () => this._kitOfferToken !== token;
    let offer;
    try {
      offer = await QM.kits.offer(chatId);
    } catch {
      if (stale()) return;
      if (this._kitOfferChecked === chatId) this._kitOfferChecked = null;
      // The pause belongs to this chat, and only while it's still the one shown.
      if (QM.state.chatId === chatId) this._kitOfferFailed = { chatId, at: Date.now() };
      return;
    }
    if (stale() || QM.state.chatId !== chatId || !this.isOpenFlag) return;
    if (offer.kits.length === 0 && !offer.playerChanged) {
      if (offer.unrecorded) QM.kits.dismiss(chatId, []).catch(() => {});
      return;
    }
    let all;
    try {
      all = (await QM.kits.list()).kits;
    } catch {
      // A failed load can try again on the next paint.
      if (stale()) return;
      if (this._kitOfferChecked === chatId) this._kitOfferChecked = null;
      // The pause belongs to this chat, and only while it's still the one shown.
      if (QM.state.chatId === chatId) this._kitOfferFailed = { chatId, at: Date.now() };
      return;
    }
    if (stale() || QM.state.chatId !== chatId || !this.isOpenFlag) return;
    const kits = all.filter((kit) => offer.kits.some((entry) => entry.id === kit.id));
    const body = document.createElement("div");
    Object.assign(body.style, { display: "flex", flexDirection: "column", gap: "8px" });
    const who = offer.playerKey?.startsWith("character:") ? "Character" : "Persona";
    const reopen = () => {
      if (kits.length === 0 || QM.state.chatId !== chatId) return;
      this._openKitWindow("Kits", [body], "360px", () =>
        QM.kits
          .dismiss(
            chatId,
            kits.map((kit) => kit.id),
          )
          .catch(() => {}),
      );
      paint(false);
    };
    const paint = (playerChanged) => {
      const nodes = [];
      if (playerChanged) {
        const keep = qmKitSecondary("Keep inventory");
        keep.addEventListener("click", () => {
          QM.kits.dismiss(chatId, []).catch(qmKitError);
          if (kits.length === 0) this._closeKitWindow();
          else paint(false);
        });
        const reset = qmKitDanger("Reset inventory");
        reset.addEventListener("click", async () => {
          const message = "Delete every item and outfit in this chat? Undo reset in Kits… can bring them back.";
          const listed = (QM.state.items ?? []).map((item) => item.id);
          const chatToken = QM.state._chatToken;
          const owner = this.kitWindowBackdrop;
          if (!(await hostConfirm({ message, tone: "destructive" }))) return;
          // As in Settings: nothing is sent once the chat or its window changed.
          if (QM.state.chatId !== chatId || QM.state._chatToken !== chatToken || this.kitWindowBackdrop !== owner)
            return;
          const outcome = await QM.state._mutate(QM.kits.reset(chatId, listed));
          if (!outcome?.ok || QM.state.chatId !== chatId || this.kitWindowBackdrop !== owner) return;
          QM.kits.dismiss(chatId, []).catch(() => {});
          if (kits.length === 0) this._closeKitWindow();
          else paint(false);
        });
        const choose = qmKitPrimary("Import a kit…");
        choose.addEventListener("click", async () => {
          const owner = this.kitWindowBackdrop;
          await QM.kits.dismiss(chatId, []).catch(() => {});
          if (QM.state.chatId !== chatId || this.kitWindowBackdrop !== owner) return;
          this._closeKitWindow();
          this._openKits();
        });
        nodes.push(
          qmKitCard(
            "choose",
            qmKitText(`${who} switched.`, { bold: true }),
            qmKitText("This chat still has the items and outfits from before.", { muted: true, size: "11px" }),
            qmKitRow(keep, reset, choose),
          ),
        );
      }
      if (kits.length > 0) {
        nodes.push(qmKitHeading("For this character", kits.length));
        if (offer.empty && !playerChanged)
          nodes.push(qmKitText("This chat has no items yet.", { muted: true, size: "11px" }));
        for (const kit of [...kits]) {
          const importButton = qmKitPrimary("Import");
          importButton.addEventListener("click", () => {
            QM.kits.dismiss(chatId, [kit.id]).catch(() => {});
            kits.splice(kits.indexOf(kit), 1);
            this._openKitImport(kit, reopen);
          });
          const notNow = qmKitSecondary("Not now");
          notNow.addEventListener("click", () => {
            QM.kits.dismiss(chatId, [kit.id]).catch(qmKitError);
            kits.splice(kits.indexOf(kit), 1);
            if (kits.length === 0) this._closeKitWindow();
            else paint(false);
          });
          nodes.push(
            qmKitCard(null, qmKitText(kit.name, { bold: true }), qmKitContents(kit), qmKitRow(importButton, notNow)),
          );
        }
      }
      body.replaceChildren(...nodes);
    };
    // Closing the window is Not now for what it still shows.
    const notNowAll = () =>
      QM.kits
        .dismiss(
          chatId,
          kits.map((kit) => kit.id),
        )
        .catch(() => {});
    this._openKitWindow("Kits", [body], "360px", notNowAll);
    paint(offer.playerChanged);
  },

  // Settings → Data: Reset inventory, as in a new chat.
  _buildResetInventoryRow() {
    const row = document.createElement("div");
    Object.assign(row.style, { display: "flex", alignItems: "center", gap: "10px" });
    const description = document.createElement("span");
    description.textContent = "Delete every item and outfit, as in a new chat. Settings stay.";
    Object.assign(description.style, { fontSize: "11px", color: "var(--muted-foreground, inherit)", flex: "1" });
    const button = qmKitDanger("Reset inventory");
    button.addEventListener("click", async () => {
      const items = QM.state.items ?? [];
      const outfits = QM.state.outfits ?? [];
      const message = `Delete ${qmKitCount(items.length, "item")} and ${qmKitCount(outfits.length, "outfit")} from this chat? Undo reset in Kits… can bring them back.`;
      const chatId = QM.state.chatId;
      const chatToken = QM.state._chatToken;
      if (!(await hostConfirm({ message, tone: "destructive" }))) return;
      if (QM.state.chatId !== chatId || QM.state._chatToken !== chatToken) return;
      await QM.state._mutate(
        QM.kits.reset(
          chatId,
          items.map((item) => item.id),
        ),
      );
    });
    row.append(description, button);
    return row;
  },
});

// ===== 90-element.js =====
// Quartermaster — capability package client entrypoint.
// Registers <marinara-capability-quartermaster>, mounted by the host once per
// slot instance with a "view" attribute telling us which one — "toolbar" for
// the compact roleplay-tracker icon button (opens QM.dock, the floating
// panel), "tracker" for the tracker-panel slot, which renders the real
// inline accordion (QM.panel, 15-panel.js) directly rather than being a
// launcher.
//
// Persona-only inventory: party members have none yet.
//
// Game Mode: confirmed unreachable, not just undocumented — AppShell.tsx
// gates the Tracker Panel with `activeChat?.mode === "roleplay"`, and
// RoleplayHUD.tsx (which renders the roleplay-tracker toolbar button) is
// Roleplay-only by construction. No package code can route around either.

// A backpack, stroke-based to match the app's own (Lucide-style) toolbar
// icons rather than looking like a pasted-in logo image. Deliberately not a
// person silhouette — that's Persona Stats' icon.
const QM_ICON_SVG =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
  '<rect x="5" y="8" width="14" height="13" rx="2"></rect>' +
  '<path d="M9 8V6a3 3 0 0 1 6 0v2"></path>' +
  '<rect x="9" y="12" width="6" height="4" rx="1"></rect>' +
  "</svg>";

class QuartermasterElement extends HTMLElement {
  constructor() {
    super();
    this._props = null;
    this._onPropsEvent = () => this._render();
  }

  set capabilityProps(value) {
    this._props = value;
    this._render();
  }

  get capabilityProps() {
    return this._props;
  }

  static get observedAttributes() {
    return ["view"];
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (name === "view" && oldValue !== newValue) this._render();
  }

  connectedCallback() {
    this.addEventListener("marinara-capability-props", this._onPropsEvent);
    this._render();
  }

  disconnectedCallback() {
    this.removeEventListener("marinara-capability-props", this._onPropsEvent);
    if (QM.panel.container === this) QM.panel.unmount();
  }

  get _chatId() {
    return this._props && typeof this._props.chatId === "string" ? this._props.chatId : null;
  }

  _render() {
    if (!this.isConnected) return;
    // The host puts a new element in the page before it hands over the props.
    // Without them there is no word on the chat yet, and taking that for "no
    // chat" would end a Generate missing images run whenever a menu or the
    // tracker panel opens.
    if (this._props) QM.state.setChat(this._chatId);

    const view = this.getAttribute("view");
    if (view === "tracker") {
      QM.panel.mount(this);
      return;
    }

    // Mirrors disconnectedCallback's own cleanup, for when "view" changes on
    // an element that's still connected (observedAttributes watches it for
    // exactly this) -- otherwise the toolbar button below overwrites
    // QM.panel's own DOM while QM.panel still thinks it's mounted here.
    if (QM.panel.container === this) QM.panel.unmount();

    let button = this._button;
    if (!button || !this.contains(button)) {
      button = document.createElement("button");
      button.type = "button";
      button.innerHTML = QM_ICON_SVG;
      button.addEventListener("click", () => QM.dock.toggle());
      this.replaceChildren(button);
      this._button = button;
    }

    const props = this._props;
    const hostClass = props && typeof props.toolbarButtonClass === "string" ? props.toolbarButtonClass : "";
    button.className = `${hostClass} qm-launch`.trim();
    button.title = "Quartermaster";
    button.setAttribute("aria-label", "Quartermaster");
    button.setAttribute("aria-pressed", QM.dock.isOpen() ? "true" : "false");
  }
}

const QUARTERMASTER_TAG = "marinara-capability-quartermaster";
if (!customElements.get(QUARTERMASTER_TAG)) customElements.define(QUARTERMASTER_TAG, QuartermasterElement);

})();
