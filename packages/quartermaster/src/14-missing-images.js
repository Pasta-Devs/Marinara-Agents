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
