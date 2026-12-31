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
