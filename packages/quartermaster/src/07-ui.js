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
