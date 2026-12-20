import { BookOpen, ChevronDown, Database, LoaderCircle, Maximize2, Play, RotateCcw, Square } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  MEMORY_NAG_DEFAULT_VAULT_PROMPT,
  MEMORY_NAG_DEFAULTS,
  MEMORY_NAG_VAULT_PROMPT_MAX_LENGTH,
  type MemoryNagSettings,
  type MemoryNagVault,
} from "../../../../shared/src/features/agents/memory-nag/schema.js";
import { Modal } from "../../components/ui/Modal";
import { Select } from "../../components/ui/Select";
import { memoryNagRequest } from "./api";
import { runScanConnectionPicker } from "./connection-picker";
import { useMemoryNagTranslation } from "./localization";
import { MemoryNagVaultModal } from "./MemoryNagVault";
import type { CapabilityProps, MemoryNagScanProgress } from "./types";

const NUMBER_FIELDS = [
  {
    key: "messagesPerBatch",
    label: "memoryNag.settings.messagesPerBatch",
    help: "memoryNag.settings.messagesPerBatchHelp",
    min: 5,
    max: 200,
  },
  {
    key: "memoriesPerCharacter",
    label: "memoryNag.settings.memoriesPerCharacter",
    help: "memoryNag.settings.memoriesPerCharacterHelp",
    min: 1,
    max: 50,
  },
  {
    key: "memoriesToConsider",
    label: "memoryNag.settings.memoriesToConsider",
    help: "memoryNag.settings.memoriesToConsiderHelp",
    min: 1,
    max: 50,
  },
  {
    key: "memoriesToInject",
    label: "memoryNag.settings.memoriesToInject",
    help: "memoryNag.settings.memoriesToInjectHelp",
    min: 1,
    max: 20,
  },
] as const;

function clampSettings(settings: MemoryNagSettings): MemoryNagSettings {
  const clamped = { ...settings };
  for (const field of NUMBER_FIELDS) {
    clamped[field.key] = Math.min(field.max, Math.max(field.min, Math.trunc(clamped[field.key])));
  }
  return clamped;
}

export function MemoryNagSettings({ props }: { props: CapabilityProps }) {
  const { t } = useMemoryNagTranslation();
  const { onDirtyChange } = props;
  const chatId = props.chatId ?? "";
  const [settings, setSettings] = useState<MemoryNagSettings>({ ...MEMORY_NAG_DEFAULTS });
  const [vaultOpen, setVaultOpen] = useState(false);
  const [pickerOpenChatId, setPickerOpenChatId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [scanScope, setScanScope] = useState("all");
  const [rangeStart, setRangeStart] = useState("1");
  const [rangeEnd, setRangeEnd] = useState("");
  const [promptExpanded, setPromptExpanded] = useState(false);
  const [promptMacrosOpen, setPromptMacrosOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [scanMessage, setScanMessage] = useState("");
  const [progress, setProgress] = useState<MemoryNagScanProgress | null>(null);
  const scanController = useRef<AbortController | null>(null);
  const hydratedChatId = useRef<string | null>(null);
  const panelTokenRef = useRef(0);
  const settingsRef = useRef<MemoryNagSettings>({ ...MEMORY_NAG_DEFAULTS });
  const settingsVersionRef = useRef(0);
  const attemptedVersionRef = useRef(0);
  const failedVersionRef = useRef(0);
  const retryCountRef = useRef(0);
  const onDirtyChangeRef = useRef(onDirtyChange);
  const createButtonRef = useRef<HTMLButtonElement>(null);
  const expandPromptButtonRef = useRef<HTMLButtonElement>(null);
  const macrosButtonRef = useRef<HTMLButtonElement>(null);
  const vault = useQuery({
    enabled: Boolean(chatId),
    queryKey: ["memory-nag", "settings", chatId],
    queryFn: () => memoryNagRequest<MemoryNagVault>(`/vault/${encodeURIComponent(chatId)}`),
  });

  useEffect(() => {
    if (!vault.data || vault.data.chatId !== chatId || hydratedChatId.current === chatId) return;
    hydratedChatId.current = chatId;
    settingsRef.current = vault.data.settings;
    settingsVersionRef.current = 0;
    attemptedVersionRef.current = 0;
    failedVersionRef.current = 0;
    retryCountRef.current = 0;
    setSettings(vault.data.settings);
    onDirtyChange?.(false);
  }, [chatId, onDirtyChange, vault.data]);

  useEffect(() => {
    panelTokenRef.current += 1;
  }, [chatId]);

  useEffect(() => {
    onDirtyChangeRef.current = onDirtyChange;
  }, [onDirtyChange]);

  useEffect(() => {
    return () => {
      panelTokenRef.current += 1;
      scanController.current?.abort();
      onDirtyChangeRef.current?.(false);
    };
  }, []);

  const updateSettings = (patch: Partial<MemoryNagSettings>) => {
    const next = { ...settingsRef.current, ...patch };
    settingsRef.current = next;
    settingsVersionRef.current += 1;
    setSettings(next);
    setMessage("");
    onDirtyChange?.(true);
  };

  const saveSettings = useCallback(async () => {
    const saveChatId = chatId;
    const version = settingsVersionRef.current;
    const nextSettings = clampSettings(settingsRef.current);
    settingsRef.current = nextSettings;
    setSettings(nextSettings);
    setSaving(true);
    setMessage("");
    try {
      const saved = await memoryNagRequest<MemoryNagVault>(
        `/settings/${encodeURIComponent(saveChatId)}`,
        "PATCH",
        nextSettings,
      );
      if (hydratedChatId.current === saveChatId) {
        attemptedVersionRef.current = Math.max(attemptedVersionRef.current, version);
        failedVersionRef.current = 0;
        retryCountRef.current = 0;
      }
      if (hydratedChatId.current === saveChatId && settingsVersionRef.current === version) {
        settingsRef.current = saved.settings;
        setSettings(saved.settings);
        onDirtyChange?.(false);
      }
    } catch (error) {
      if (hydratedChatId.current === saveChatId && settingsVersionRef.current === version) {
        retryCountRef.current += 1;
        if (retryCountRef.current >= 2) failedVersionRef.current = version;
      }
      throw error;
    } finally {
      setSaving(false);
    }
  }, [chatId, onDirtyChange]);

  useEffect(() => {
    const version = settingsVersionRef.current;
    if (
      !chatId ||
      hydratedChatId.current !== chatId ||
      saving ||
      scanning ||
      attemptedVersionRef.current >= version ||
      failedVersionRef.current >= version
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      void saveSettings().catch((error) => setMessage(error instanceof Error ? error.message : String(error)));
    }, 500);
    return () => window.clearTimeout(timer);
  }, [chatId, saveSettings, saving, scanning, settings]);

  const scanChat = async () => {
    const controller = new AbortController();
    scanController.current = controller;
    setScanning(true);
    setScanOpen(true);
    setMessage("");
    setScanMessage("");
    setProgress(null);
    let created = 0;
    let resolved = 0;
    let scanId: string | undefined;
    let previousProgress: Pick<MemoryNagScanProgress, "checkpointMessageId" | "processed"> | null = null;
    try {
      await saveSettings();
      let range: { startMessageId: string; endMessageId: string; afterMessageId?: string; scanId?: string } | undefined;
      if (scanScope === "range") {
        const start = Number(rangeStart);
        const end = Number(rangeEnd);
        const { messageIds } = await memoryNagRequest<{ messageIds: string[] }>(
          `/scan/${encodeURIComponent(chatId)}`,
          "GET",
          undefined,
          controller.signal,
        );
        if (
          !Number.isSafeInteger(start) ||
          !Number.isSafeInteger(end) ||
          start < 1 ||
          end < start ||
          end > messageIds.length
        ) {
          throw new Error(t("memoryNag.settings.rangeInvalid", { count: messageIds.length }));
        }
        range = { startMessageId: messageIds[start - 1], endMessageId: messageIds[end - 1] };
        const session = await memoryNagRequest<{ scanId: string }>(
          `/scan/${encodeURIComponent(chatId)}/range`,
          "POST",
          range,
          controller.signal,
        );
        scanId = session.scanId;
        range.scanId = scanId;
      }
      while (!controller.signal.aborted) {
        const next = await memoryNagRequest<MemoryNagScanProgress>(
          `/scan/${encodeURIComponent(chatId)}`,
          "POST",
          range,
          controller.signal,
        );
        created += next.created;
        resolved += next.resolved;
        setProgress({ ...next, created, resolved });
        if (next.done) {
          setScanMessage(t("memoryNag.settings.complete"));
          break;
        }
        if (
          previousProgress?.checkpointMessageId === next.checkpointMessageId &&
          previousProgress.processed === next.processed
        ) {
          setScanMessage(t("memoryNag.settings.stalled"));
          break;
        }
        previousProgress = next;
        if (range && next.checkpointMessageId) range.afterMessageId = next.checkpointMessageId;
      }
      await vault.refetch();
    } catch (error) {
      if (!controller.signal.aborted) setScanMessage(error instanceof Error ? error.message : String(error));
    } finally {
      if (scanId) {
        await memoryNagRequest(
          `/scan/${encodeURIComponent(chatId)}/range/${encodeURIComponent(scanId)}`,
          "DELETE",
          undefined,
          AbortSignal.timeout(5_000),
        ).catch(() => undefined);
      }
      if (scanController.current === controller) scanController.current = null;
      setScanning(false);
    }
  };

  const stopScan = () => {
    setScanMessage(t("memoryNag.settings.stopped"));
    scanController.current?.abort();
  };

  const hasHostPicker = typeof props.ui?.pickConnection === "function";
  const pickerOpen = Boolean(chatId) && pickerOpenChatId === chatId;
  const selectedConnection = settings.scanConnectionId
    ? ((props.connections ?? []).find((connection) => connection.id === settings.scanConnectionId) ?? null)
    : null;
  const connectionPrimaryLabel = selectedConnection
    ? selectedConnection.name || selectedConnection.model || selectedConnection.id
    : settings.scanConnectionId
      ? settings.scanConnectionId
      : t("memoryNag.settings.agentConnection");
  const connectionModelHint =
    selectedConnection?.name && selectedConnection?.model && selectedConnection.model !== selectedConnection.name
      ? selectedConnection.model
      : null;

  const openConnectionPicker = async () => {
    if (scanning || pickerOpen || !hasHostPicker || !chatId) return;
    const pickToken = panelTokenRef.current;
    const pickChatId = chatId;
    await runScanConnectionPicker({
      ui: props.ui,
      chatId: pickChatId,
      currentValue: settingsRef.current.scanConnectionId ?? null,
      title: t("memoryNag.settings.scanConnection"),
      defaultLabel: t("memoryNag.settings.agentConnection"),
      isCurrentPanel: () => panelTokenRef.current === pickToken,
      onOpen: (openChatId) => setPickerOpenChatId(openChatId),
      onClose: (closedChatId) => setPickerOpenChatId((current) => (current === closedChatId ? null : current)),
      onSelect: (value) => updateSettings({ scanConnectionId: value }),
      onError: (errorMessage) => setMessage(errorMessage),
    });
  };

  if (!chatId || props.chatMode !== "roleplay") return <div className="mn-status">{t("memoryNag.error.noChat")}</div>;

  return (
    <section className="mn-shell mn-stack">
      <div className="mn-label">
        <label className="mn-label-title" htmlFor="mn-memory-nag-scan-connection">
          {t("memoryNag.settings.scanConnection")}
        </label>
        {hasHostPicker ? (
          <button
            id="mn-memory-nag-scan-connection"
            type="button"
            className="mari-chrome-field mn-field mn-picker-trigger"
            disabled={scanning}
            aria-describedby="mn-memory-nag-scan-connection-help"
            aria-haspopup="dialog"
            aria-expanded={pickerOpen}
            data-connection-value={settings.scanConnectionId ?? ""}
            onClick={() => void openConnectionPicker()}
          >
            <span className="mn-picker-value">
              {connectionPrimaryLabel}
              {connectionModelHint ? <span className="mn-picker-hint">{` · ${connectionModelHint}`}</span> : null}
            </span>
            <ChevronDown className="mn-picker-chevron" aria-hidden="true" />
          </button>
        ) : (
          <Select
            id="mn-memory-nag-scan-connection"
            label={t("memoryNag.settings.scanConnection")}
            className="mari-chrome-field mn-field"
            disabled={scanning}
            aria-describedby="mn-memory-nag-scan-connection-help"
            value={settings.scanConnectionId ?? ""}
            placeholder={connectionPrimaryLabel}
            onChange={(value) => updateSettings({ scanConnectionId: value || null })}
            options={[
              { value: "", label: t("memoryNag.settings.agentConnection") },
              ...(props.connections ?? []).map((connection) => ({
                value: connection.id,
                label: `${connection.name}${connection.model ? ` · ${connection.model}` : ""}`,
              })),
            ]}
          />
        )}
        <small id="mn-memory-nag-scan-connection-help">{t("memoryNag.settings.connectionHelp")}</small>
      </div>
      <div className="mn-label">
        <label className="mn-label-title" htmlFor="mn-memory-nag-vault-prompt">
          {t("memoryNag.settings.vaultPrompt")}
        </label>
        <small>{t("memoryNag.settings.vaultPromptHelp")}</small>
        <div className="mn-prompt-field">
          <textarea
            id="mn-memory-nag-vault-prompt"
            className="mari-chrome-field mn-field mn-textarea mn-prompt-textarea"
            disabled={scanning}
            maxLength={MEMORY_NAG_VAULT_PROMPT_MAX_LENGTH}
            rows={3}
            value={settings.vaultPrompt}
            onChange={(event) => updateSettings({ vaultPrompt: event.target.value })}
          />
          <div className="mn-prompt-tools">
            <button
              ref={expandPromptButtonRef}
              type="button"
              className="mn-prompt-tool"
              onClick={() => setPromptExpanded(true)}
              title={t("memoryNag.settings.expandPrompt")}
              aria-label={t("memoryNag.settings.expandPrompt")}
            >
              <Maximize2 className="mn-icon" aria-hidden="true" />
            </button>
            <button
              ref={macrosButtonRef}
              type="button"
              className="mn-prompt-tool"
              onClick={() => setPromptMacrosOpen(true)}
              title={t("memoryNag.settings.macroReference")}
              aria-label={t("memoryNag.settings.macroReference")}
            >
              <BookOpen className="mn-icon" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="mn-prompt-tool"
              disabled={scanning || settings.vaultPrompt === MEMORY_NAG_DEFAULT_VAULT_PROMPT}
              onClick={() => updateSettings({ vaultPrompt: MEMORY_NAG_DEFAULT_VAULT_PROMPT })}
              title={t("memoryNag.settings.resetPrompt")}
              aria-label={t("memoryNag.settings.resetPrompt")}
            >
              <RotateCcw className="mn-icon" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
      <div className="mn-number-grid">
        {NUMBER_FIELDS.map((field) => (
          <label className="mn-number-field" key={field.key}>
            <span className="mn-number-copy">
              <strong>{t(field.label)}</strong>
              <small>{t(field.help)}</small>
            </span>
            <input
              className="mari-chrome-field mn-field mn-number-input"
              type="number"
              min={field.min}
              max={field.max}
              disabled={scanning}
              value={settings[field.key]}
              onChange={(event) => {
                const parsed = Number.parseInt(event.target.value, 10);
                if (!Number.isFinite(parsed)) return;
                updateSettings({ [field.key]: parsed });
              }}
              onBlur={() => updateSettings({ [field.key]: clampSettings(settingsRef.current)[field.key] })}
            />
          </label>
        ))}
      </div>
      {message ? (
        <div className="mn-status" role="status">
          {message}
        </div>
      ) : null}
      <label className="mn-label">
        <span>{t("memoryNag.settings.scanScope")}</span>
        <Select
          label={t("memoryNag.settings.scanScope")}
          className="mari-chrome-field mn-field"
          disabled={scanning}
          value={scanScope}
          onChange={setScanScope}
          options={[
            { value: "all", label: t("memoryNag.settings.scanAll") },
            { value: "range", label: t("memoryNag.settings.scanRange") },
          ]}
        />
      </label>
      {scanScope === "range" ? (
        <div className="mn-stack">
          <p className="mn-muted">{t("memoryNag.settings.rangeHelp")}</p>
          <div className="mn-number-grid">
            <label className="mn-label">
              <span>{t("memoryNag.settings.rangeStart")}</span>
              <input
                type="number"
                min={1}
                step={1}
                className="mari-chrome-field mn-field"
                disabled={scanning}
                value={rangeStart}
                onChange={(event) => setRangeStart(event.target.value)}
              />
            </label>
            <label className="mn-label">
              <span>{t("memoryNag.settings.rangeEnd")}</span>
              <input
                type="number"
                min={Number(rangeStart) || 1}
                step={1}
                className="mari-chrome-field mn-field"
                disabled={scanning}
                value={rangeEnd}
                onChange={(event) => setRangeEnd(event.target.value)}
              />
            </label>
          </div>
        </div>
      ) : null}
      <div className="mn-actions">
        <button
          ref={createButtonRef}
          type="button"
          className="mari-agent-settings-action"
          disabled={saving || scanning}
          onClick={() => void scanChat()}
        >
          <Play className="mn-icon" aria-hidden="true" />
          {t("memoryNag.settings.scan")}
        </button>
        <button type="button" className="mari-agent-settings-action" onClick={() => setVaultOpen(true)}>
          <Database className="mn-icon" aria-hidden="true" />
          {t("memoryNag.settings.vault")}
        </button>
      </div>
      {vaultOpen ? <MemoryNagVaultModal props={props} onClose={() => setVaultOpen(false)} /> : null}
      <Modal
        open={promptExpanded}
        onClose={() => setPromptExpanded(false)}
        title={t("memoryNag.settings.vaultPrompt")}
        width="max-w-5xl"
        restoreFocusRef={expandPromptButtonRef}
        panelClassName="mn-shell"
        chatFloatingPanel
        mobileFullscreen
      >
        <textarea
          className="mari-chrome-field mn-field mn-expanded-prompt"
          disabled={scanning}
          maxLength={MEMORY_NAG_VAULT_PROMPT_MAX_LENGTH}
          value={settings.vaultPrompt}
          onChange={(event) => updateSettings({ vaultPrompt: event.target.value })}
        />
      </Modal>
      <Modal
        open={promptMacrosOpen}
        onClose={() => setPromptMacrosOpen(false)}
        title={t("memoryNag.settings.macroReference")}
        restoreFocusRef={macrosButtonRef}
        panelClassName="mn-shell"
        contentClassName="mn-stack"
        chatFloatingPanel
        mobileFullscreen
      >
        <p className="mn-muted">{t("memoryNag.settings.macroReferenceHelp")}</p>
        <div className="mn-macro-list">
          {["{{user}}", "{{char}}", "{{characters}}", "{{input}}", "{{date}}", "{{time}}"].map((macro) => (
            <code key={macro}>{macro}</code>
          ))}
        </div>
      </Modal>
      <Modal
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        title={t("memoryNag.settings.progressTitle")}
        closeDisabled={scanning}
        restoreFocusRef={createButtonRef}
        panelClassName="mn-shell"
        contentClassName="mn-stack"
        chatFloatingPanel
        mobileFullscreen
      >
        {progress ? (
          <progress
            className="mn-progress"
            max={Math.max(progress.total, 1)}
            value={Math.min(progress.processed, progress.total)}
          />
        ) : null}
        {progress || scanning ? (
          <div className="mn-status mn-row" role="status">
            {scanning ? <LoaderCircle className="mn-icon mn-spin" aria-hidden="true" /> : null}
            {progress
              ? t("memoryNag.settings.progress", {
                  processed: progress.processed,
                  total: progress.total,
                  created: progress.created,
                  resolved: progress.resolved,
                })
              : t("memoryNag.settings.preparing")}
          </div>
        ) : null}
        {scanMessage ? (
          <div className="mn-status" role="status">
            {scanMessage}
          </div>
        ) : null}
        <div className="mn-actions mn-actions-end">
          {scanning ? (
            <button type="button" className="mari-agent-settings-action" onClick={stopScan}>
              <Square className="mn-icon" aria-hidden="true" />
              {t("memoryNag.settings.stop")}
            </button>
          ) : (
            <>
              <button type="button" className="mari-agent-settings-action" onClick={() => setScanOpen(false)}>
                {t("memoryNag.settings.closeProgress")}
              </button>
              <button
                type="button"
                className="mari-agent-settings-action mari-agent-settings-action--primary"
                onClick={() => {
                  setScanOpen(false);
                  setVaultOpen(true);
                }}
              >
                <Database className="mn-icon" aria-hidden="true" />
                {t("memoryNag.settings.vault")}
              </button>
            </>
          )}
        </div>
      </Modal>
    </section>
  );
}
