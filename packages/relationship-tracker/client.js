"use strict";

(() => {
  const TAG_NAME = "marinara-capability-relationship-tracker";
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

  class RelationshipTrackerElement extends HTMLElement {
    static get observedAttributes() {
      return ["view"];
    }

    constructor() {
      super();
      this.attachShadow({ mode: "open" });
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
      this._mobileDialog = null;
      this.onCapabilityProps = () => this.syncProps();
    }

    set capabilityProps(value) {
      this._props = value;
      if (this.isConnected) this.syncProps();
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
          await this.loadPanel(chatId);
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
      if (this.shadowRoot.querySelector?.("form[data-unsaved]")) return true;
      const active = this.shadowRoot.activeElement;
      return Boolean(active?.closest?.("[data-relationship-editor], [data-persona-editor], [data-history-review]") &&
        /^(INPUT|TEXTAREA|SELECT)$/u.test(active.tagName));
    }

    setActiveLineLabel(key) {
      this._activeLineLabel = key;
      for (const group of this.shadowRoot.querySelectorAll?.("[data-line-group]") ?? []) {
        group.classList.toggle("line-label-active", group.dataset.lineGroup === key);
      }
    }

    // The selected line stays marked while its editor still shows it.
    markSelectedLine() {
      for (const line of this.shadowRoot.querySelectorAll?.("[data-line-key]") ?? []) {
        const open = line.dataset.selectPair
          ? line.dataset.selectPair === this._editorPairKey
          : line.dataset.selectPersona === this._editorPersonaCharacterId;
        const selected = open && line.dataset.lineKey === this._selectedLineKey;
        line.setAttribute("aria-pressed", String(selected));
        line.closest("[data-line-group]")?.classList.toggle("line-selected", selected);
      }
    }

    // Opens a line from the web in its editor. Unsaved changes in either editor are kept until the same line is selected again.
    selectLine(line) {
      const key = line.dataset.lineKey;
      const pair = line.dataset.selectPair;
      const target = pair ?? line.dataset.selectPersona;
      const switching = target !== (pair ? this._editorPairKey : this._editorPersonaCharacterId);
      // The render below redraws both editors, so a draft in either one blocks the switch.
      const notices = this.shadowRoot.querySelectorAll?.("form[data-unsaved] [data-unsaved-notice]") ?? [];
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
      for (const next of this.shadowRoot.querySelectorAll?.("[data-line-key]") ?? []) {
        if (next.dataset.lineKey === key) next.focus();
      }
    }

    // Collapse in place: a full render() would wipe unsaved editor input.
    setSectionCollapsed(collapsed) {
      rememberSectionCollapsed(collapsed);
      const toggle = this.shadowRoot.querySelector?.("[data-section-toggle]");
      toggle?.setAttribute("aria-expanded", String(!collapsed));
      toggle?.setAttribute("title", `${collapsed ? "Expand" : "Collapse"} ${SECTION_TITLE}`);
      const body = this.shadowRoot.querySelector?.("[data-section-body]");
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

    async loadPanel(chatId) {
      const token = ++this._requestToken;
      try {
        const response = await apiFetch(`/api/relationship-tracker/v1/chats/${encodeURIComponent(chatId)}/panel`);
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(responseError(response, body, "Relationship web read failed"));
        const characters = Array.isArray(body?.characters) ? body.characters : [];
        const portraits = Object.fromEntries(await Promise.all(characters.map(async (character) => [
          character.characterId,
          await this.loadPortrait(character.characterId),
        ])));
        if (token !== this._requestToken || chatId !== this.currentChatId()) return;
        this._panel = { chatId, status: "ready", value: body, portraits, error: "" };
      } catch (error) {
        if (token !== this._requestToken || chatId !== this.currentChatId()) return;
        this._panel = {
          chatId,
          status: "error",
          value: null,
          portraits: {},
          error: error instanceof Error ? error.message : String(error),
        };
      }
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
      for (const button of this.shadowRoot.querySelectorAll?.("[data-mode]") ?? []) {
        button.addEventListener("click", () => void this.saveSettings(button.dataset.mode, lookback));
      }
      const input = this.shadowRoot.querySelector?.("[data-lookback]");
      input?.addEventListener("change", () => {
        const next = Number.parseInt(input.value, 10);
        if (settings?.injectionMode && Number.isInteger(next) && next > 0) {
          void this.saveSettings(settings.injectionMode, next);
        } else {
          this.render();
        }
      });
      const characterASelect = this.shadowRoot.querySelector?.("[data-editor-character-a]");
      const characterBSelect = this.shadowRoot.querySelector?.("[data-editor-character-b]");
      const selectPair = () => {
        const characterAId = characterASelect?.value;
        const characterBId = characterBSelect?.value;
        if (!characterAId || !characterBId || characterAId === characterBId) return;
        this._editorPairKey = pairKey(characterAId, characterBId);
        this.render();
      };
      characterASelect?.addEventListener("change", selectPair);
      characterBSelect?.addEventListener("change", selectPair);
      const stateSelect = this.shadowRoot.querySelector?.("[data-editor-state]");
      stateSelect?.addEventListener("change", () => {
        const defined = stateSelect.value === "defined";
        for (const control of this.shadowRoot.querySelectorAll?.("[data-defined-field]") ?? []) {
          control.disabled = !defined;
        }
        for (const control of this.shadowRoot.querySelectorAll?.("[data-editor-label], [data-editor-description]") ?? []) {
          control.required = defined;
        }
      });
      const editorForm = this.shadowRoot.querySelector?.("[data-relationship-editor]");
      editorForm?.addEventListener("submit", (event) => {
        event.preventDefault();
        const pair = parsePairKey(this._editorPairKey);
        if (!pair) return;
        const state = stateSelect?.value === "defined" ? "defined" : "undefined";
        const label = this.shadowRoot.querySelector?.("[data-editor-label]")?.value?.trim() ?? "";
        const description = this.shadowRoot.querySelector?.("[data-editor-description]")?.value?.trim() ?? "";
        const category = this.shadowRoot.querySelector?.("[data-editor-category]")?.value ?? "neutral";
        void this.saveManualRelationship({
          ...pair,
          state,
          label: state === "defined" ? label : "",
          description: state === "defined" ? description : "",
          colorCategory: state === "defined" ? category : null,
          manuallyLocked: this.shadowRoot.querySelector?.("[data-editor-lock]")?.checked === true,
        });
      });
      const resume = this.shadowRoot.querySelector?.("[data-resume-automatic]");
      resume?.addEventListener("click", () => {
        const pair = parsePairKey(this._editorPairKey);
        if (pair) void this.resumeAutomaticRelationship(pair);
      });
      this.shadowRoot.querySelector?.("[data-persona-visibility]")?.addEventListener("click", () => {
        void this.setPersonaVisibility(this._panel.value?.showPersona !== true);
      });
      const personaCharacter = this.shadowRoot.querySelector?.("[data-persona-character]");
      personaCharacter?.addEventListener("change", () => {
        this._editorPersonaCharacterId = personaCharacter.value;
        this.render();
      });
      const personaState = this.shadowRoot.querySelector?.("[data-persona-state]");
      personaState?.addEventListener("change", () => {
        const defined = personaState.value === "defined";
        for (const control of this.shadowRoot.querySelectorAll?.("[data-persona-defined-field]") ?? []) control.disabled = !defined;
        for (const control of this.shadowRoot.querySelectorAll?.("[data-persona-label], [data-persona-description]") ?? []) {
          control.required = defined;
        }
      });
      this.shadowRoot.querySelector?.("[data-persona-editor]")?.addEventListener("submit", (event) => {
        event.preventDefault();
        const persona = this._panel.value?.persona;
        const characterId = personaCharacter?.value;
        if (!persona?.id || !characterId) return;
        const state = personaState?.value === "defined" ? "defined" : "undefined";
        void this.saveManualPersonaPerception({
          characterId,
          personaId: persona.id,
          state,
          label: state === "defined" ? this.shadowRoot.querySelector?.("[data-persona-label]")?.value?.trim() ?? "" : "",
          description: state === "defined" ? this.shadowRoot.querySelector?.("[data-persona-description]")?.value?.trim() ?? "" : "",
          colorCategory: state === "defined" ? this.shadowRoot.querySelector?.("[data-persona-category]")?.value ?? "neutral" : null,
          manuallyLocked: this.shadowRoot.querySelector?.("[data-persona-lock]")?.checked === true,
        });
      });
      this.shadowRoot.querySelector?.("[data-persona-resume]")?.addEventListener("click", () => {
        const persona = this._panel.value?.persona;
        const characterId = personaCharacter?.value;
        if (persona?.id && characterId) void this.resumeAutomaticPersonaPerception({ characterId, personaId: persona.id });
      });
      const historyForm = this.shadowRoot.querySelector?.("[data-history-update]");
      const historyCount = this.shadowRoot.querySelector?.("[data-history-count]");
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
      for (const row of this.shadowRoot.querySelectorAll?.("[data-review-change]") ?? []) {
        const index = Number(row.dataset.reviewChange);
        for (const control of row.querySelectorAll?.("[data-review-field]") ?? []) {
          // Choices change the row's wording and fields, so they re-render; typing only updates the draft.
          const choice = control.tagName === "SELECT";
          control.addEventListener(choice ? "change" : "input", () => {
            this.updateReviewChange(index, control.dataset.reviewField, control.value, choice);
          });
        }
        row.querySelector?.("[data-review-remove]")?.addEventListener("click", () => this.removeReviewChange(index));
      }
      for (const button of this.shadowRoot.querySelectorAll?.("[data-review-save]") ?? []) {
        button.addEventListener("click", () => void this.saveReviewedChanges(button.dataset.reviewSave));
      }
      this.shadowRoot.querySelector?.("[data-review-dismiss]")?.addEventListener("click", () => this.dismissReview());
      const reviewDetails = this.shadowRoot.querySelector?.("[data-review-details]");
      reviewDetails?.addEventListener("toggle", () => {
        if (this._history.review) this._history.review.detailsOpen = reviewDetails.open;
      });
      for (const hitTarget of this.shadowRoot.querySelectorAll?.("[data-line-key]") ?? []) {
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
      for (const form of this.shadowRoot.querySelectorAll?.("[data-relationship-editor], [data-persona-editor]") ?? []) {
        form.addEventListener("input", () => { form.dataset.unsaved = "true"; });
      }
      this.markSelectedLine();
      const graph = this.shadowRoot.querySelector?.("[data-relationship-web]");
      graph?.addEventListener("pointerup", (event) => {
        const packageLine = event.target?.closest?.("[data-line-key]");
        if ((event.pointerType === "touch" || event.pointerType === "pen") && !packageLine && this._activeLineLabel !== null) {
          this.setActiveLineLabel(null);
        }
      });
      this.shadowRoot.querySelector?.("[data-section-toggle]")?.addEventListener("click", () => {
        this.setSectionCollapsed(!isSectionCollapsed());
      });
      const settingsDetails = this.shadowRoot.querySelector?.("[data-settings-details]");
      settingsDetails?.addEventListener("toggle", () => { this._settingsOpen = settingsDetails.open; });
      const helpDetails = this.shadowRoot.querySelector?.("[data-help-details]");
      helpDetails?.addEventListener("toggle", () => { this._helpOpen = helpDetails.open; });
      const retry = this.shadowRoot.querySelector?.("[data-retry]");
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
          <g class="edge${this._activeLineLabel === edgeId ? " line-label-active" : ""}" data-edge="${escapeHtml(edgeId)}" style="--edge-color:${color}" data-line-group="${escapeHtml(edgeId)}">
            <line class="edge-visible" x1="${edge.nodeA.x}" y1="${edge.nodeA.y}" x2="${edge.nodeB.x}" y2="${edge.nodeB.y}"></line>
            <line class="edge-hit" data-line-key="${escapeHtml(edgeId)}" data-select-pair="${escapeHtml(pairKey(edge.characterAId, edge.characterBId))}" x1="${edge.nodeA.x}" y1="${edge.nodeA.y}" x2="${edge.nodeB.x}" y2="${edge.nodeB.y}" tabindex="0" role="button" aria-pressed="false" aria-label="${escapeHtml(accessible)}">
              <title>${escapeHtml(accessible)}</title>
            </line>
            <text class="edge-label" aria-hidden="true" x="${midpointX}" y="${midpointY - 8}" text-anchor="middle">${escapeHtml(truncate(label, 44))}</text>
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
            preserveAspectRatio="xMidYMid slice" clip-path="url(#portrait-clip-${index})"></image>
        ` : "";
        return `
          <g class="character-node" data-character-id="${escapeHtml(node.characterId)}" transform="translate(${node.x} ${node.y})" role="img" aria-label="${escapeHtml(node.name)}">
            <title>${escapeHtml(node.name)}</title>
            <defs><clipPath id="portrait-clip-${index}"><circle r="${radius}"></circle></clipPath></defs>
            <circle class="portrait-fallback" r="${radius}"></circle>
            <text class="portrait-initials" text-anchor="middle" dominant-baseline="central">${escapeHtml(initials(node.name))}</text>
            ${portraitImage}
            <circle class="portrait-outline" r="${radius}"></circle>
            <text class="character-name" y="${radius + 18}" text-anchor="middle">${escapeHtml(name)}</text>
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
          return `<g class="persona-spoke${this._activeLineLabel === spokeId ? " line-label-active" : ""}" data-line-group="${escapeHtml(spokeId)}" style="--edge-color:${color}">
            <line class="persona-spoke-visible" x1="${node.x}" y1="${node.y}" x2="${endX}" y2="${endY}" marker-end="url(#persona-arrow)"></line>
            <line class="edge-hit" data-line-key="${escapeHtml(spokeId)}" data-select-persona="${escapeHtml(entry.characterId)}" x1="${node.x}" y1="${node.y}" x2="${endX}" y2="${endY}" tabindex="0" role="button" aria-pressed="false" aria-label="${escapeHtml(accessible)}"><title>${escapeHtml(accessible)}</title></line>
            <text class="edge-label" aria-hidden="true" x="${midpointX}" y="${midpointY - 8}" text-anchor="middle">${escapeHtml(truncate(label, 44))}</text>
          </g>`;
        }).join("");
    }

    renderPersonaNode(value) {
      if (value?.showPersona !== true || !value?.persona) return "";
      return `<g class="persona-node" transform="translate(${GRAPH_WIDTH / 2} ${GRAPH_HEIGHT / 2})" role="img" aria-label="Active persona ${escapeHtml(value.persona.name)}">
        <circle class="persona-halo" r="48"></circle><circle class="persona-core" r="36"></circle>
        <text class="portrait-initials" text-anchor="middle" dominant-baseline="central">${escapeHtml(initials(value.persona.name))}</text>
        <text class="character-name" y="58" text-anchor="middle">${escapeHtml(truncate(value.persona.name, 22))}</text>
      </g>`;
    }

    renderGraph(value) {
      const characters = Array.isArray(value?.characters) ? value.characters : [];
      if (characters.length === 0) {
        return `<div class="empty-web"><span aria-hidden="true">◎</span><p>No character cards are assigned to this Roleplay chat.</p></div>`;
      }
      const positions = circularPositions(characters, { reserveCenter: value?.showPersona === true && Boolean(value?.persona) });
      const edges = definedEdges(value, positions);
      const personaSpokes = this.renderPersonaSpokes(value, positions);
      return `
        <div class="web-frame ${characters.length > 12 ? "dense-web" : ""}" data-character-count="${characters.length}">
          <svg class="relationship-web" data-relationship-web viewBox="0 0 ${GRAPH_WIDTH} ${GRAPH_HEIGHT}" role="group" aria-label="Relationship web with ${characters.length} characters and ${edges.length} defined relationships">
            <defs><marker id="persona-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z"></path></marker></defs>
            <g class="edges">${this.renderEdges(edges)}${personaSpokes}</g>
            <g class="nodes">${this.renderNodes(positions)}${this.renderPersonaNode(value)}</g>
          </svg>
          ${edges.length === 0 && !personaSpokes ? `<p class="web-note">No defined relationships yet.</p>` : ""}
        </div>
      `;
    }

    renderEditor(value, busy) {
      const saving = this._panel.status === "saving";
      const characters = Array.isArray(value?.characters) ? value.characters : [];
      if (characters.length < 2) {
        return `<section class="editor" aria-label="Relationship editor"><h4>Relationship editor</h4><p>Assign at least two character cards to edit a relationship.</p></section>`;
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
      const characterOptions = (selectedId, disabledId) => characters.map((character) => `
        <option value="${escapeHtml(character.characterId)}" ${character.characterId === selectedId ? "selected" : ""} ${character.characterId === disabledId ? "disabled" : ""}>
          ${escapeHtml(character.name)}
        </option>
      `).join("");
      return `
        <section class="editor" aria-label="Relationship editor">
          <div class="section-heading">
            <h4>Relationship editor</h4>
            ${relationship.manuallyLocked ? `<span class="lock-status">Manually locked</span>` : `<span class="automatic-status">Automatic</span>`}
          </div>
          <form data-relationship-editor>
            <fieldset ${unavailable ? "disabled" : ""}>
              <label>
                Character A
                <select data-editor-character-a>${characterOptions(selectedCharacterA.characterId, selectedCharacterB.characterId)}</select>
              </label>
              <label>
                Character B
                <select data-editor-character-b>${characterOptions(selectedCharacterB.characterId, selectedCharacterA.characterId)}</select>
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
              <label class="wide-field">
                Label
                <input data-editor-label data-defined-field type="text" maxlength="80" value="${escapeHtml(relationship.label)}" ${defined ? "required" : "disabled"}>
              </label>
              <label class="wide-field">
                Description
                <textarea data-editor-description data-defined-field maxlength="240" rows="3" aria-describedby="relationship-description-help" ${defined ? "required" : "disabled"}>${escapeHtml(relationship.description)}</textarea>
                <small id="relationship-description-help">Write any brief single-line summary of this pair's dynamic. Character-card IDs are not allowed.</small>
              </label>
              <label class="wide-field lock-choice">
                <input data-editor-lock type="checkbox" ${relationship.manuallyLocked ? "checked" : ""}>
                Lock this relationship against automatic updates
              </label>
              <p class="review-note wide-field" data-unsaved-notice role="status"></p>
              <div class="editor-actions wide-field">
                <button type="submit">${saving ? "Saving…" : "Save relationship"}</button>
                ${relationship.manuallyLocked ? `<button type="button" class="secondary" data-resume-automatic>Resume automatic updates</button>` : ""}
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
      if (!persona) return `<section class="editor persona-editor"><div class="section-heading"><h4>Active persona</h4></div><p>This chat has no active persona.</p></section>`;
      const selected = characters.find((entry) => entry.characterId === this._editorPersonaCharacterId) ?? characters[0];
      if (!selected) return "";
      this._editorPersonaCharacterId = selected.characterId;
      const perception = (Array.isArray(value.personaPerceptions) ? value.personaPerceptions : []).find((entry) => entry.characterId === selected.characterId) ?? {
        state: "undefined", label: "", description: "", colorCategory: "neutral", manuallyLocked: false,
      };
      const defined = perception.state === "defined";
      return `<section class="editor persona-editor" aria-label="Persona perception editor">
        <div class="section-heading"><h4>Character perception of ${escapeHtml(persona.name)}</h4><button type="button" class="secondary" data-persona-visibility ${busy ? "disabled" : ""}>${value.showPersona === true ? "Hide persona from graphic" : "Show persona in graphic"}</button></div>
        <p>Graphics visibility does not disable tracking or prompt injection.</p>
        <form data-persona-editor><fieldset ${busy || value?.configured !== true ? "disabled" : ""}>
          <label>Character<select data-persona-character>${characters.map((entry) => `<option value="${escapeHtml(entry.characterId)}" ${entry.characterId === selected.characterId ? "selected" : ""}>${escapeHtml(entry.name)}</option>`).join("")}</select></label>
          <label>State<select data-persona-state><option value="defined" ${defined ? "selected" : ""}>Defined</option><option value="undefined" ${defined ? "" : "selected"}>Undefined</option></select></label>
          <label>Color category<select data-persona-category data-persona-defined-field ${defined ? "" : "disabled"}>${["positive", "neutral", "negative", "complicated"].map((category) => `<option value="${category}" ${perception.colorCategory === category ? "selected" : ""}>${category[0].toUpperCase()}${category.slice(1)}</option>`).join("")}</select></label>
          <label class="wide-field">Label<input data-persona-label data-persona-defined-field maxlength="80" value="${escapeHtml(perception.label)}" ${defined ? "required" : "disabled"}></label>
          <label class="wide-field">Character's Perception<textarea data-persona-description data-persona-defined-field maxlength="240" rows="3" ${defined ? "required" : "disabled"}>${escapeHtml(perception.description)}</textarea></label>
          <label class="wide-field lock-choice"><input data-persona-lock type="checkbox" ${perception.manuallyLocked ? "checked" : ""}>Lock this perception against automatic updates</label>
          <p class="review-note wide-field" data-unsaved-notice role="status"></p>
          <div class="editor-actions wide-field"><button type="submit">Save perception</button>${perception.manuallyLocked ? `<button type="button" class="secondary" data-persona-resume>Resume automatic updates</button>` : ""}</div>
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
        feedback = `<p class="history-success" role="status">Processed ${processed} recent message${processed === 1 ? "" : "s"}; saved ${savedParts.join(" and ")}${ignored > 0 ? `; preserved ${ignored} manually locked update${ignored === 1 ? "" : "s"}` : ""}.</p>`;
      } else if (history.status === "error" && review) {
        feedback = "";
      } else if (history.status === "error") {
        feedback = `<p class="error" role="alert">${escapeHtml(history.error)}</p>`;
      } else if (updating) {
        feedback = `<p role="status" aria-live="polite">Starting the bounded history update…</p>`;
      }
      return `
        <section class="history-update" aria-label="Update relationships from history">
          <div class="section-heading"><h4>Update from History</h4><span>1–100 messages</span></div>
          <form class="history-form" data-history-update>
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
      const footer = `${defined ? "" : `<p class="wide-field">Undefined removes this line from the web.</p>`}${change.note ? `<p class="review-note wide-field">${escapeHtml(change.note)}</p>` : ""}${change.issue ? `<p class="error wide-field">${escapeHtml(change.issue)}</p>` : ""}<div class="editor-actions wide-field"><button type="button" class="secondary" data-review-remove>Remove this change</button></div>`;
      const open = `<fieldset class="review-change${change.issue ? " needs-fix" : ""}" data-review-change="${index}" ${disabled ? "disabled" : ""}>`;
      if (change.kind === "card") {
        const nameA = escapeHtml(names.get(change.aliasA) ?? "Character A");
        const nameB = escapeHtml(names.get(change.aliasB) ?? "Character B");
        return `${open}
          <legend>${nameA} and ${nameB}</legend>
          <label>Character A<select data-review-field="aliasA">${characterOptions(change.aliasA)}</select></label>
          <label>Character B<select data-review-field="aliasB">${characterOptions(change.aliasB)}</select></label>
          ${stateField}${colorField}
          <label class="wide-field">Label<input data-review-field="label" type="text" maxlength="48" value="${escapeHtml(change.label)}" ${off}></label>
          <label class="wide-field">How ${nameA} sees ${nameB}<input data-review-field="perspectiveA" type="text" maxlength="80" placeholder="For example: trusts ${nameB}" value="${escapeHtml(change.perspectiveA)}" ${off}></label>
          <label class="wide-field">How ${nameB} sees ${nameA}<input data-review-field="perspectiveB" type="text" maxlength="80" placeholder="For example: trusts ${nameA}" value="${escapeHtml(change.perspectiveB)}" ${off}></label>
          ${footer}
        </fieldset>`;
      }
      const name = escapeHtml(names.get(change.alias) ?? "This character");
      const persona = escapeHtml(review.persona?.name ?? "the persona");
      return `${open}
        <legend>${name}'s view of ${persona}</legend>
        <label>Character<select data-review-field="alias">${characterOptions(change.alias)}</select></label>
        ${stateField}${colorField}
        <label class="wide-field">Label<input data-review-field="label" type="text" maxlength="80" value="${escapeHtml(change.label)}" ${off}></label>
        <label class="wide-field">Character's Perception<textarea data-review-field="perception" maxlength="240" rows="2" placeholder="For example: ${name} sees ${persona} as a trusted friend" ${off}>${escapeHtml(change.perception)}</textarea></label>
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
        <div class="history-review" data-history-review>
          <p class="${review.savedAny ? "" : "error"}" role="${review.savedAny ? "status" : "alert"}">${headline}</p>
          ${guidance ? `<p>${guidance}</p>` : ""}
          ${review.changes.map((change, index) => this.renderReviewChange(change, index, review, names, disabled)).join("")}
          ${cardCount > 0 && personaCount > 0 ? `<p>Relationship changes and perceptions of ${persona} are saved separately.</p>` : ""}
          ${review.error ? `<p class="error" role="alert">${escapeHtml(review.error)}</p>` : ""}
          <div class="editor-actions">
            ${saveButton("card", cardCount, `Save ${countOf(cardCount, "relationship change")}`)}
            ${saveButton("persona", personaCount, `Save ${countOf(personaCount, "perception")} of ${persona}`)}
            <button type="button" class="secondary" data-review-dismiss ${review.saving ? "disabled" : ""}>Dismiss</button>
          </div>
          <details class="review-details" data-review-details ${review.detailsOpen ? "open" : ""}>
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
        <details class="settings" data-settings-details ${(this._settingsOpen ?? !mode) ? "open" : ""}>
          <summary>Tracker settings</summary>
          <div class="settings-body">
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
      const slot = this.shadowRoot.querySelector?.("[data-processing-status-slot]");
      if (slot) slot.innerHTML = this.renderProcessingStatus();
      const headerSlot = this.shadowRoot.querySelector?.("[data-processing-header-slot]");
      if (headerSlot) headerSlot.innerHTML = this.renderHeaderActivity();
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
      return `<span class="section-spinner" aria-hidden="true" title="${this.processingLabel()}"></span>`;
    }

    renderSectionHeader(collapsed) {
      return `
        <div class="section-header">
          <button type="button" class="section-toggle" data-section-toggle aria-expanded="${!collapsed}" aria-controls="relationship-tracker-body" title="${collapsed ? "Expand" : "Collapse"} ${SECTION_TITLE}">
            <span class="section-chevron" aria-hidden="true">${svgIcon(CHEVRON_ICON_PATHS, "0.6875rem")}</span>
            <span class="section-icon" aria-hidden="true">${svgIcon(WEB_ICON_PATHS, "0.6875rem")}</span>
            <span class="section-title">${SECTION_TITLE}</span>
          </button>
          <span class="section-actions" data-processing-header-slot>${this.renderHeaderActivity()}</span>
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
          <div class="processing-status" role="status" aria-live="polite" data-processing-source="${history ? "history" : "automatic"}">
            <span class="processing-spinner" aria-hidden="true"></span>
            <span>${label}</span>
          </div>
        `;
      }
      return status.error ? `<p class="status-warning" role="status">${escapeHtml(status.error)}</p>` : "";
    }

    renderTracker() {
      this._pendingLineSwitch = null; // The editors are drawn again without unsaved changes.
      const chatId = this.currentChatId();
      const state = this._panel;
      let content;
      if (!chatId) {
        content = "<p>Open a Roleplay group chat to view its relationship web.</p>";
      } else if (state.status === "loading" || (state.status === "idle" && !state.value)) {
        content = "<div class=\"loading\"><span aria-hidden=\"true\"></span><p>Loading relationship web…</p></div>";
      } else if (state.status === "error") {
        content = `<p class="error">${escapeHtml(state.error)}</p><button type="button" data-retry>Retry</button>`;
      } else {
        const saving = state.status === "saving";
        const busy = saving || this._history.status === "updating" || Boolean(this._history.review?.saving);
        // One error slot for every action (settings, relationship, persona), visible even with fewer than two cards.
        const actionError = state.error ? `<p class="error" role="alert">${escapeHtml(state.error)}</p>` : "";
        content = `${actionError}${this.renderGraph(state.value)}${this.renderHistory(state.value, busy)}${this.renderEditor(state.value, busy)}${this.renderPersonaEditor(state.value, busy)}${this.renderSettings(state.value, busy)}`;
      }
      const ownHeader = !this.hostProvidesHeader();
      const collapsed = ownHeader && isSectionCollapsed();
      this.replaceChildren?.(); // Drop a toolbar tile left in light DOM by an earlier view.
      this.shadowRoot.innerHTML = `
        <style>
          :host { display: block; min-width: 0; color: var(--foreground, #f5f5f5); container-type: inline-size; }
          * { box-sizing: border-box; }
          /* No card of its own: the host's section shell supplies the background, veil and divider, as for built-in trackers. */
          .relationship-tracker { display: block; min-width: 0; font: inherit; }
          .section-body { display: grid; min-width: 0; gap: 0.7rem; padding: clamp(0.45rem, 2.5cqw, 0.8rem); overflow: hidden; }
          .section-body[hidden] { display: none; }
          /* Mirrors the Engine's SectionHeader (SectionControls.tsx) and its constrained-width title scale. */
          .section-header { position: relative; display: flex; min-height: 1.75rem; align-items: center; gap: 0.25rem; border-bottom: 1px solid color-mix(in oklab, var(--border, #3f3f46) 42%, transparent); padding: 0.125rem 0.25rem; }
          .section-toggle { display: flex; flex: 1 1 0%; min-width: 0; align-items: center; align-self: stretch; gap: 0.25rem; margin: 0; padding: 0; border: 0; border-radius: var(--radius-sm, 0.25rem); color: inherit; background: transparent; font: inherit; text-align: left; cursor: pointer; user-select: none; overflow-wrap: normal; transition: background-color .15s cubic-bezier(.4, 0, .2, 1); }
          .section-toggle:hover { background: color-mix(in oklab, var(--accent, #27272a) 18%, transparent); }
          .section-toggle:focus-visible { outline: none; box-shadow: inset 0 0 0 1px var(--border, #3f3f46); }
          .section-chevron, .section-icon { display: flex; flex-shrink: 0; align-items: center; justify-content: center; height: 0.875rem; color: var(--tracker-profile-icon, var(--muted-foreground, #a1a1aa)); }
          .section-chevron { width: 0.75rem; opacity: .6; }
          .section-chevron svg { transition: transform .15s cubic-bezier(.16, 1, .3, 1); }
          .section-toggle[aria-expanded="false"] .section-chevron svg { transform: rotate(-90deg); }
          .section-icon { width: 0.875rem; opacity: .75; }
          .section-title { min-width: 0; flex: 1 1 0%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: color-mix(in oklab, var(--foreground, #f4f4f5) 62%, transparent); font-size: calc(0.625rem * var(--tracker-panel-font-scale, 1)); font-weight: 600; line-height: calc(0.75rem * var(--tracker-panel-font-scale, 1)); letter-spacing: 0.08em; text-transform: uppercase; }
          .section-actions { display: flex; min-height: 1.5rem; flex-shrink: 0; align-items: center; gap: 0.125rem; margin-left: 0.125rem; }
          .section-actions:empty { display: none; }
          .section-spinner { width: 0.75rem; height: 0.75rem; margin: 0.375rem; border: 2px solid color-mix(in oklab, var(--muted-foreground, #a1a1aa) 28%, transparent); border-top-color: color-mix(in oklab, var(--muted-foreground, #a1a1aa) 62%, transparent); border-radius: 999px; animation: spin .8s linear infinite; }
          h4, p, fieldset { margin: 0; }
          h4 { font-size: 0.84rem; line-height: 1.3; }
          p { color: var(--muted-foreground, #a3a3a3); font-size: 0.78rem; line-height: 1.4; }
          .error { color: color-mix(in srgb, #ef4444 65%, var(--foreground, #f5f5f5)); }
          .processing-slot { display: contents; }
          .processing-slot:empty { display: none; }
          .processing-status { display: flex; align-items: center; gap: 0.5rem; min-width: 0; border: 1px solid color-mix(in srgb, var(--primary, #67e8f9) 45%, transparent); border-radius: 0.55rem; padding: 0.42rem 0.55rem; color: var(--foreground, #f5f5f5); background: color-mix(in srgb, var(--primary, #67e8f9) 10%, transparent); font-size: 0.75rem; font-weight: 650; }
          .processing-spinner { flex: 0 0 auto; width: 0.85rem; height: 0.85rem; border: 2px solid color-mix(in srgb, var(--primary, #67e8f9) 28%, transparent); border-top-color: var(--primary, #67e8f9); border-radius: 999px; animation: spin .8s linear infinite; }
          .status-warning { color: color-mix(in srgb, #f59e0b 65%, var(--foreground, #f5f5f5)); }
          .loading, .empty-web { display: grid; place-items: center; gap: 0.45rem; min-height: 9rem; text-align: center; }
          .loading span { width: 1.25rem; height: 1.25rem; border: 2px solid color-mix(in srgb, var(--primary, #67e8f9) 25%, transparent); border-top-color: var(--primary, #67e8f9); border-radius: 999px; animation: spin .8s linear infinite; }
          .empty-web span { font-size: 2.25rem; color: var(--muted-foreground, #a3a3a3); opacity: .65; }
          @keyframes spin { to { transform: rotate(360deg); } }
          .web-frame { position: relative; min-width: 0; min-height: 14rem; border: 1px solid color-mix(in srgb, var(--border, #64748b) 72%, transparent); border-radius: 0.7rem; overflow: hidden; background: radial-gradient(circle at 50% 48%, color-mix(in srgb, var(--primary, #67e8f9) 7%, transparent), transparent 62%); }
          .relationship-web { display: block; width: 100%; min-height: 14rem; max-height: min(31rem, 72vh); aspect-ratio: ${GRAPH_WIDTH} / ${GRAPH_HEIGHT}; overflow: visible; }
          .edge-visible { stroke: var(--edge-color); stroke-width: 4; stroke-linecap: round; opacity: .82; vector-effect: non-scaling-stroke; }
          .persona-spoke-visible { stroke: var(--edge-color); stroke-width: 3; stroke-dasharray: 7 5; opacity: .88; vector-effect: non-scaling-stroke; }
          #persona-arrow path { fill: var(--muted-foreground, #a3a3a3); }
          .persona-halo { fill: color-mix(in srgb, var(--primary, #67e8f9) 12%, transparent); stroke: var(--primary, #67e8f9); stroke-width: 2; stroke-dasharray: 5 4; }
          .persona-core { fill: color-mix(in srgb, var(--primary, #67e8f9) 32%, var(--background, #111827)); stroke: var(--primary, #67e8f9); stroke-width: 3; }
          .edge-hit { stroke: transparent; stroke-width: 18; stroke-linecap: round; pointer-events: stroke; cursor: pointer; vector-effect: non-scaling-stroke; }
          .edge:focus-within .edge-visible, .edge:hover .edge-visible, .edge.line-label-active .edge-visible, .edge.line-selected .edge-visible { opacity: 1; stroke-width: 6; }
          .persona-spoke:focus-within .persona-spoke-visible, .persona-spoke:hover .persona-spoke-visible, .persona-spoke.line-label-active .persona-spoke-visible, .persona-spoke.line-selected .persona-spoke-visible { opacity: 1; stroke-width: 5; }
          /* The wide hit line doubles as the selected line's halo. */
          .line-selected .edge-hit { stroke: color-mix(in srgb, var(--edge-color) 30%, transparent); }
          .edge-label { fill: var(--foreground, #fff); stroke: color-mix(in srgb, var(--background, #111827) 92%, transparent); stroke-width: 5px; paint-order: stroke; stroke-linejoin: round; font-size: 14px; font-weight: 700; opacity: 0; pointer-events: none; transition: opacity .12s ease; }
          .edge:focus-within .edge-label, .edge:hover .edge-label, .edge.line-label-active .edge-label, .persona-spoke:focus-within .edge-label, .persona-spoke:hover .edge-label, .persona-spoke.line-label-active .edge-label, .line-selected .edge-label { opacity: 1; }
          .portrait-fallback { fill: color-mix(in srgb, var(--primary, #67e8f9) 22%, var(--background, #111827)); }
          .portrait-initials { fill: var(--foreground, #fff); font-size: 19px; font-weight: 750; }
          .portrait-outline { fill: none; stroke: color-mix(in srgb, var(--primary, #67e8f9) 70%, var(--border, #64748b)); stroke-width: 3; vector-effect: non-scaling-stroke; }
          .character-name { fill: var(--foreground, #fff); stroke: color-mix(in srgb, var(--background, #111827) 92%, transparent); stroke-width: 4px; paint-order: stroke; stroke-linejoin: round; font-size: 14px; font-weight: 700; }
          .dense-web .character-name { font-size: 11px; }
          .dense-web .portrait-initials { font-size: 15px; }
          .web-note { position: absolute; inset-inline: 0; bottom: 0.4rem; text-align: center; pointer-events: none; }
          .history-update, .editor, .settings { border-top: 1px solid var(--border, rgba(127,127,127,.35)); padding-top: 0.6rem; }
          .history-update, .editor { display: grid; gap: 0.55rem; }
          .history-form { display: grid; grid-template-columns: minmax(0, 1fr) minmax(8rem, auto); align-items: end; gap: 0.5rem; }
          .history-form label { display: grid; gap: 0.3rem; }
          .history-form input { width: 6rem; }
          .history-success { color: color-mix(in srgb, #10b981 65%, var(--foreground, #f5f5f5)); }
          .history-review { display: grid; gap: 0.55rem; }
          .review-change { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 0.5rem; margin: 0; border: 1px solid color-mix(in srgb, var(--border, #64748b) 72%, transparent); border-radius: 0.55rem; padding: 0.55rem; }
          .review-change.needs-fix { border-color: color-mix(in srgb, #ef4444 60%, var(--border, #64748b)); }
          .review-change legend { padding: 0 0.25rem; color: var(--foreground, #f5f5f5); font-size: 0.78rem; font-weight: 650; }
          .review-change label { display: grid; align-content: start; gap: 0.3rem; }
          .review-note { color: color-mix(in srgb, #f59e0b 65%, var(--foreground, #f5f5f5)); }
          /* Hidden, not display:none, so the empty status region stays in the accessibility tree and its note is announced. */
          [data-unsaved-notice]:empty { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
          .review-change .editor-actions { justify-content: flex-end; }
          .review-change .editor-actions button { flex: 0 0 auto; padding: 0.3rem 0.55rem; font-size: 0.75rem; }
          .review-details pre { max-height: 14rem; margin: 0.4rem 0 0; padding: 0.45rem; overflow: auto; border-radius: 0.45rem; background: color-mix(in srgb, var(--border, #64748b) 18%, transparent); font-size: 0.72rem; white-space: pre-wrap; overflow-wrap: anywhere; }
          .section-heading { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.4rem; }
          .lock-status, .automatic-status { border-radius: 999px; padding: 0.16rem 0.45rem; font-size: 0.68rem; font-weight: 700; }
          .lock-status { color: color-mix(in srgb, #f59e0b 65%, var(--foreground, #f5f5f5)); background: rgba(245, 158, 11, .16); }
          .automatic-status { color: color-mix(in srgb, #10b981 65%, var(--foreground, #f5f5f5)); background: rgba(16, 185, 129, .14); }
          .editor fieldset { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 0.55rem; padding: 0; border: 0; }
          .wide-field { grid-column: 1 / -1; }
          .editor label { display: grid; align-content: start; gap: 0.3rem; }
          .editor .lock-choice { display: flex; flex-direction: row; flex-wrap: nowrap; align-items: flex-start; justify-content: flex-start; }
          .lock-choice input { flex: 0 0 auto; width: auto; margin-top: 0.15em; }
          .editor-actions { display: flex; flex-wrap: wrap; gap: 0.45rem; }
          .editor-actions button { flex: 1 1 9rem; }
          .secondary { color: var(--muted-foreground, #a3a3a3); }
          summary { cursor: pointer; color: var(--muted-foreground, #a3a3a3); font-size: 0.78rem; font-weight: 650; }
          .panel-help { border-bottom: 1px solid var(--border, rgba(127,127,127,.35)); padding-bottom: 0.55rem; }
          .panel-help p { padding-top: 0.4rem; }
          .settings-body { display: grid; gap: 0.6rem; padding-top: 0.65rem; }
          .settings fieldset { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 0.4rem; padding: 0; border: 0; }
          legend { grid-column: 1 / -1; margin-bottom: 0.3rem; font-size: 0.75rem; color: var(--muted-foreground, #a3a3a3); }
          button, input, select, textarea { min-width: 0; border: 1px solid var(--border, rgba(127,127,127,.4)); border-radius: 0.45rem; color: inherit; background: var(--background, rgba(127,127,127,.08)); font: inherit; }
          button { padding: 0.45rem 0.55rem; cursor: pointer; overflow-wrap: anywhere; }
          button[aria-pressed="true"] { border-color: var(--primary, #67e8f9); background: color-mix(in srgb, var(--primary, #67e8f9) 18%, transparent); }
          button:disabled, input:disabled, select:disabled, textarea:disabled { cursor: default; opacity: 0.55; }
          label { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem; font-size: 0.78rem; }
          input, select, textarea { width: 100%; padding: 0.38rem 0.45rem; }
          .settings input { width: 4.5rem; }
          textarea { resize: vertical; line-height: 1.35; }
          @container (max-width: 320px) {
            .section-body { padding: 0.45rem; }
            .history-form, .editor fieldset, .settings fieldset { grid-template-columns: 1fr; }
            .editor label, .wide-field { grid-column: 1; }
            .review-change { grid-template-columns: 1fr; }
            .relationship-web { min-height: 12rem; }
            .edge-label, .character-name { font-size: 13px; }
          }
          @media (prefers-reduced-motion: reduce) { .loading span, .processing-spinner, .section-spinner { animation: none; } .edge-label, .section-toggle, .section-chevron svg { transition: none; } }
        </style>
        <section class="relationship-tracker" aria-label="${SECTION_TITLE}">
          ${ownHeader ? this.renderSectionHeader(collapsed) : ""}
          <div class="section-body" id="relationship-tracker-body" data-section-body ${collapsed ? "hidden" : ""}>
            <details class="panel-help" data-help-details ${this._helpOpen ? "open" : ""}>
              <summary>Panel size & layout</summary>
              <p>Choose Compact, Standard, or Expanded under Settings → Appearance → Tracker Panel → Desktop size. Use the Tracker Panel header controls to dock or detach the whole panel.</p>
            </details>
            <div class="processing-slot" data-processing-status-slot>${this.renderProcessingStatus()}</div>
            ${content}
          </div>
        </section>
      `;
      this.bindControls();
    }

    renderToolbar() {
      const hostClass = typeof this._props?.toolbarButtonClass === "string" ? this._props.toolbarButtonClass.trim() : "";
      if (this._props?.mobileCompact) {
        // Keep the launcher and open native dialog mounted across asynchronous panel/status renders.
        if (!this.querySelector("[data-mobile-tracker]")) {
          this.shadowRoot.innerHTML = `<style>
            :host { display: contents; }
            dialog { box-sizing: border-box; width: min(40rem, calc(100vw - 1rem)); max-height: calc(100dvh - 1rem); margin: auto auto 0.5rem; padding: 0; border: 1px solid var(--border, #52525b); border-radius: 1rem; background: var(--card, #27272a); color: var(--foreground, #f5f5f5); font: inherit; }
            dialog::backdrop { background: rgb(15 12 24 / 65%); }
            .mobile-header { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: 0.75rem 1rem; border-bottom: 1px solid var(--border, #52525b); }
            h2 { margin: 0; font-size: 1rem; }
            .mobile-close { min-width: 44px; min-height: 44px; border: 0; border-radius: 0.5rem; background: var(--muted, #3f3f46); color: inherit; font: inherit; }
            .mobile-body { max-height: calc(100dvh - 6rem); overflow: auto; overscroll-behavior: contain; }
          </style><slot></slot>`;
          this.innerHTML = `<button type="button" class="${escapeHtml(hostClass)}" data-mobile-tracker aria-label="${escapeHtml(UI_TEXT["ui.relationshipTracker.open"])}" aria-haspopup="dialog" aria-expanded="false" style="min-width:44px;min-height:44px;display:inline-flex;align-items:center;justify-content:center">${svgIcon(WEB_ICON_PATHS, "0.875rem")}</button>`;
          this.querySelector("[data-mobile-tracker]").addEventListener("click", () => this.openMobileTracker());
        }
        if (this._mobileDialog) this._mobileDialog.querySelector(TAG_NAME).capabilityProps = this._props;
        return;
      }
      this.closeMobileTracker(false);
      if (hostClass) {
        // Wear the host's chat-widget button class like other packages' controls. Host classes style only light
        // DOM, so the tile is slotted. It has no action of its own: presses pass through, so in the Trackers
        // window they open the drawer, as a built-in tracker's preview does.
        this.shadowRoot.innerHTML = "<style>:host { display: contents; }</style><slot></slot>";
        this.innerHTML = `<span class="${escapeHtml(hostClass)}" role="img" aria-label="${SECTION_TITLE}" style="pointer-events: none;">${svgIcon(WEB_ICON_PATHS, "0.875rem")}</span>`;
        return;
      }
      this.replaceChildren?.();
      this.shadowRoot.innerHTML = `
        <style>
          :host { display: contents; }
          button { display: inline-flex; align-items: center; justify-content: center; min-width: 2rem; min-height: 2rem; padding: 0.4rem; border: 0; border-radius: 0.5rem; color: inherit; background: transparent; font: inherit; opacity: 0.7; }
        </style>
        <button type="button" disabled aria-label="${SECTION_TITLE}" title="Relationship Tracker web loaded">${svgIcon(WEB_ICON_PATHS, "0.875rem")}</button>
      `;
    }

    openMobileTracker() {
      if (this._mobileDialog || !this.isConnected || !this._props?.mobileCompact) return;
      const dialog = document.createElement("dialog");
      if (typeof dialog.showModal !== "function") return;
      dialog.setAttribute("aria-labelledby", "mobile-tracker-title");
      dialog.innerHTML = `<div class="mobile-header"><h2 id="mobile-tracker-title">${SECTION_TITLE}</h2><button type="button" class="mobile-close" aria-label="${escapeHtml(UI_TEXT["ui.relationshipTracker.close"])}" autofocus>×</button></div><div class="mobile-body" data-relationship-sheet-body></div>`;
      dialog.querySelector(".mobile-close").addEventListener("click", () => this.closeMobileTracker());
      dialog.addEventListener("close", () => {
        if (this._mobileDialog === dialog) this.closeMobileTracker();
      });
      dialog.addEventListener("click", (event) => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) this.closeMobileTracker();
      });
      this.shadowRoot.append(dialog);
      try {
        dialog.showModal();
      } catch {
        dialog.remove();
        return;
      }
      if (!dialog.isConnected || !dialog.open) {
        dialog.remove();
        return;
      }
      // Do not connect a polling tracker or commit launcher state until presentation succeeds.
      this._mobileDialog = dialog;
      const tracker = document.createElement(TAG_NAME);
      tracker.setAttribute("view", "tracker");
      tracker.capabilityProps = this._props;
      dialog.querySelector(".mobile-body").append(tracker);
      this.querySelector("[data-mobile-tracker]").setAttribute("aria-expanded", "true");
    }

    closeMobileTracker(restoreFocus = true) {
      const dialog = this._mobileDialog;
      if (!dialog) return;
      this._mobileDialog = null;
      try {
        if (typeof dialog.close === "function") dialog.close();
      } catch {
        // A platform failure must not leave the child view or its polling connected.
      }
      dialog.remove(); // Disconnect the existing tracker view and its status polling too.
      const launcher = this.querySelector("[data-mobile-tracker]");
      launcher?.setAttribute("aria-expanded", "false");
      if (restoreFocus && this.isConnected) launcher?.focus();
    }

    render() {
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
      this.replaceChildren?.();
      this.shadowRoot.innerHTML = "";
    }
  }

  RelationshipTrackerElement.contract = Object.freeze({
    packageId: "relationship-tracker",
    stateSchemaVersion: 1,
    readApiVersion: 1,
  });

  if (!customElements.get(TAG_NAME)) customElements.define(TAG_NAME, RelationshipTrackerElement);
})();
