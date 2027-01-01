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
