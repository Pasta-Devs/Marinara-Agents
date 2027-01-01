import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Check, Plus, Search, X } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  LTM_HIDE_TAIL_MESSAGES_MAX,
  LTM_PACKAGE_AGENTS,
  ltmPackageCanAdd,
  type LtmExtractionSettingsPatch,
  type LtmGlobalSettings,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import {
  LTM_RECALL_SCORE_THRESHOLD_CEILING,
  ltmChatMemoriesModeOf,
  ltmRecallBudgetMemories,
} from "../../../../../shared/src/features/agents/long-term-memory/runtime-settings.js";
import {
  errorMessage,
  invalidateLtmQueries,
  queryKeys,
  request,
  requestHost,
  settingsQueryOptions,
  statusQueryOptions,
} from "../api";
import { autoImportNeedsConnection } from "../auto-import-status";
import { useAutoImportEvents } from "../auto-import-hooks";
import { ChatMemoriesSample } from "../chat-memories";
import {
  chatMemoriesDescriptionKey,
  chatMemoriesFlags,
  chatMemoriesLabelKey,
  chatMemoriesModes,
  chatReadFromDescriptionKey,
  chatReadFromLabelKey,
  chatReadFromOptions,
} from "../chat-memories-mode";
import {
  Button,
  Chip,
  IconButton,
  RetryButton,
  StatusSurface,
  joinedTabsProps,
  lockedActionProps,
  pressedButtonStyle,
} from "../shared-controls";
import type { LongTermMemoryDestinationProps, LtmTryRequest } from "../types";
import { Switch } from "../../../components/ui/Switch";
import { Tabs } from "../../../components/ui/Tabs";
import { ExtractionPromptTemplates } from "./ExtractionPromptTemplates";
import { ResetSettingsDialog } from "./ResetSettingsDialog";
import { TroubleshootingPanel } from "./TroubleshootingPanel";
import { TrySettingsPanel, type TrySummary } from "./TrySettingsPanel";
import { WhatModelButton } from "./WhatModelDialog";
import type { SettingsRebuildOutcome } from "./settings-shared";
import {
  changedSettings,
  defaultForms,
  levelLabelKeys,
  promptModeLabelKeys,
  resetRows,
  settingEntries,
  strictnessText,
  weightLabelKeys,
  weightText,
} from "./settings-entries";
import {
  RECALL_BUDGET_MAX,
  RECALL_BUDGET_MIN,
  activeTemplate,
  applyRecallStyle,
  applyWeight,
  extractionForm,
  extractionPayload,
  globalPayload,
  movedWeights,
  presetWeights,
  promptModes,
  same,
  settingsForm,
  sortedAccess,
  stopWordsFromText,
  withoutHiddenEdits,
  type ExtractionForm,
  type GlobalForm,
  type InstalledPackage,
  type PackageAccess,
  type RecallWeightKey,
} from "./settings-form";
import {
  accentTextColor,
  AskBox,
  EditedChip,
  FoldSection,
  NumberRow,
  OnOff,
  SelectRow,
  SettingsFormStyles,
  SettingsSection,
  SliderRow,
  SwitchRow,
  TextButton,
  TextRow,
  type SettingUndo,
} from "./settings-rows";
import { askSlurpMemories, type SlurpMemorySetting } from "./slurp-memory-offer";
import { connectionLabel, languageConnectionsQueryOptions } from "../language-connections";
import { selectLtmPluralForm, useLtmTranslation } from "../localization";
import { recallStyleDescriptionKey, recallStyleLabelKey, recallStyles, type RecallPreset } from "../recall-style";

type SettingsTab = "recall" | "extraction";
const settingsTabs: Array<{ id: SettingsTab; labelKey: string }> = [
  { id: "recall", labelKey: "ui.longTermMemory.memorysettings.recall" },
  { id: "extraction", labelKey: "ui.longTermMemory.memorysettings.extraction" },
];
const recallPresets = recallStyles.filter((style): style is RecallPreset => style !== "custom");
const levels: Array<ExtractionForm["reasoningEffort"]> = ["none", "low", "medium", "high"];

/** A question whether to turn on Slurp's matching switch, waiting for its answer. */
type SlurpOffer = { setting: SlurpMemorySetting; answer: (yes: boolean) => void };
/** Whether Long-Term Memory's own switch for Slurp is on in these settings. */
const slurpSwitchOn = (settings: GlobalForm | null, setting: SlurpMemorySetting) =>
  settings?.longTermMemoryPackageAccess.slurp2?.[setting === "flavourFromAgents" ? "read" : "add"] === true;

export default function MemorySettings({
  props,
  onDirtyChange,
  onRunSetup,
  onStartTour,
  openForConnection,
  onOpenForConnectionHandled,
  tryRequest,
  onTryRequestHandled,
  onSaveRequest,
}: LongTermMemoryDestinationProps) {
  const { t: localizeUi, locale } = useLtmTranslation();
  const memorySettingsTitleId = useId();
  const recallStyleId = useId();
  const extractionConnectionId = useId();
  const queryClient = useQueryClient();
  const global = useQuery(settingsQueryOptions);
  const status = useQuery(statusQueryOptions);
  const extraction = useQuery({
    queryKey: queryKeys.extractionSettings,
    queryFn: () => request<LtmExtractionSettingsPatch>("/extraction-settings"),
  });
  const autoImportEvents = useAutoImportEvents(extraction.data?.autoImportChatSources === true);
  const connections = useQuery(languageConnectionsQueryOptions);
  const packageReaders = useQuery({
    queryKey: queryKeys.packageReaders,
    queryFn: () =>
      request<{
        readers: Array<{
          caller: string | null;
          lastReadAt: string | null;
          reads: number;
          memories: number;
          added: number;
        }>;
      }>("/settings/package-readers"),
  });
  const installedPackages = useQuery({
    queryKey: queryKeys.installedPackages,
    queryFn: () => requestHost<InstalledPackage[]>("/capability-packages/installed"),
  });
  const agentName = (id: string) => {
    const manifest = installedPackages.data?.find((item) => item.id === id)?.manifest;
    return manifest?.localizations?.[locale]?.name || manifest?.name || id;
  };
  const availableConnections = (connections.data ?? []).filter(
    (connection) => connection.provider !== "image_generation" && connection.provider !== "video_generation",
  );
  // The host's language row flagged "default for all agents", which is what extraction uses when no connection is
  // picked. Each category (audio, decision, ...) has its own default row, and the host skips rows awaiting a profile
  // import review. ponytail: it also skips rows on blocked accounts, which this list does not show, so such a row can
  // be named here while the host falls back to the chat's connection; upgrade = a host API for the resolved default.
  const defaultAgentConnection = availableConnections.find(
    (connection) =>
      String(connection.defaultForAgents) === "true" &&
      String(connection.profileImportReviewRequired) !== "true" &&
      !["audio", "audio_generation", "decision"].includes(connection.provider),
  );
  const [globalForm, setGlobalForm] = useState<GlobalForm | null>(null);
  const [savedGlobal, setSavedGlobal] = useState<GlobalForm | null>(null);
  const [extractionFormState, setExtractionFormState] = useState<ExtractionForm | null>(null);
  const [savedExtraction, setSavedExtraction] = useState<ExtractionForm | null>(null);
  // Reset clears the forms, which then refill only from settings fetched since
  // the action started, so a failed reload shows the error surface instead of the cached settings.
  // `refillSince` resets when Settings remounts, so the fill effects also wait while a query is in
  // error: react-query keeps the data cached before the failed read, and filling from it would let
  // the next Save write the replaced settings back.
  const [refillSince, setRefillSince] = useState(0);
  const [pending, setPending] = useState("");
  // True once a save has finished and nothing was edited or discarded since; it drives the "Saved" state word. The
  // result itself is a toast, and Troubleshooting results are toasts from TroubleshootingPanel.
  const [saveFinished, setSaveFinished] = useState(false);
  // Chat Settings can open this tab with the connection field focused (once).
  const [activeTab, setActiveTab] = useState<SettingsTab>(openForConnection ? "extraction" : "recall");
  const [troubleshootingOpen, setTroubleshootingOpen] = useState(false);
  const [maintenanceBusy, setMaintenanceBusy] = useState(false);
  const [addAgentOpen, setAddAgentOpen] = useState(false);
  const addAgentRef = useRef<HTMLButtonElement>(null);
  // The row that was just removed, for its Undo.
  const [removedAgent, setRemovedAgent] = useState<{
    id: string;
    access: PackageAccess[string];
    slurp: SlurpMemorySetting[];
  } | null>(null);
  const [wordingOpen, setWordingOpen] = useState(false);
  const [promptsOpen, setPromptsOpen] = useState(false);
  const [tuningOpen, setTuningOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState<"style" | "all" | null>(null);
  const [discardAsking, setDiscardAsking] = useState(false);
  const discardButton = useRef<HTMLButtonElement>(null);
  const [tryOpen, setTryOpen] = useState(false);
  // What Activity handed over, until the panel has opened on it. Every hand-over starts the panel over.
  const [tryTarget, setTryTarget] = useState<LtmTryRequest | null>(null);
  const [tryHandovers, setTryHandovers] = useState(0);
  const [trySummary, setTrySummary] = useState<TrySummary | null>(null);
  const tryButton = useRef<HTMLButtonElement>(null);
  // An added row takes focus once it renders.
  const [focusAgent, setFocusAgent] = useState<string | null>(null);
  useEffect(() => {
    if (!focusAgent) return;
    document
      .querySelector<HTMLElement>(`[data-ltm-sharing-agent="${CSS.escape(focusAgent)}"] [data-ltm-switch]`)
      ?.focus();
    setFocusAgent(null);
  }, [focusAgent]);
  // Starting a troubleshooting action clears the "Saved" state, as every action did before.
  useEffect(() => {
    if (maintenanceBusy) setSaveFinished(false);
  }, [maintenanceBusy]);

  useEffect(() => {
    if (!global.data || global.isError || globalForm || global.dataUpdatedAt < refillSince) return;
    const next = settingsForm(global.data);
    setGlobalForm(next);
    setSavedGlobal(next);
  }, [global.data, global.dataUpdatedAt, global.isError, globalForm, refillSince]);
  useEffect(() => {
    if (!extraction.data || extraction.isError || extractionFormState || extraction.dataUpdatedAt < refillSince) return;
    const next = extractionForm(extraction.data);
    setExtractionFormState(next);
    setSavedExtraction(next);
  }, [extraction.data, extraction.dataUpdatedAt, extraction.isError, extractionFormState, refillSince]);

  const globalDirty = Boolean(globalForm && savedGlobal && !same(globalForm, savedGlobal));
  const extractionDirty = Boolean(
    extractionFormState && savedExtraction && !same(extractionFormState, savedExtraction),
  );
  const dirty = globalDirty || extractionDirty;
  useEffect(() => {
    if (!dirty) setDiscardAsking(false);
  }, [dirty]);
  // Save and Discard sit in a sticky header, but the tab holding the edit still needs its own cue: Extraction owns
  // the extraction form, and Recall owns every other global field.
  // "Hide remembered messages" and its tail are global fields that live on the Extraction tab.
  const hideDirty = Boolean(
    globalForm &&
    savedGlobal &&
    (globalForm.longTermMemoryHideImportedMessages !== savedGlobal.longTermMemoryHideImportedMessages ||
      globalForm.longTermMemoryHideTailMessages !== savedGlobal.longTermMemoryHideTailMessages),
  );
  const recallDirty = Boolean(
    globalForm &&
    savedGlobal &&
    !same(
      { ...globalForm, longTermMemoryHideImportedMessages: false, longTermMemoryHideTailMessages: 0 },
      { ...savedGlobal, longTermMemoryHideImportedMessages: false, longTermMemoryHideTailMessages: 0 },
    ),
  );
  const dirtyTabs: Partial<Record<SettingsTab, boolean>> = {
    recall: recallDirty,
    extraction: extractionDirty || hideDirty,
  };
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);

  // Discard unmounts once the form is clean (Save stays, aria-disabled), so focus moves to the active tab instead of
  // dropping to the page. The question it asked closes first, hence the frame.
  const [focusAfterSaveRequest, setFocusAfterSaveRequest] = useState(0);
  useEffect(() => {
    if (!focusAfterSaveRequest) return;
    const frame = requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active && active !== document.body && active.isConnected) return;
      document
        .querySelector<HTMLElement>('[data-ltm-surface="memory-settings"] [role="tab"][aria-selected="true"]')
        ?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [focusAfterSaveRequest]);
  // Save keeps its button focusable while it runs (aria-disabled), so this synchronous guard
  // blocks a second save before React re-renders.
  const savingRef = useRef(false);

  // Slurp's switches the user said yes to when flipping the matching Sharing switch; Save applies them, and a
  // Discard, a switch turned back off or a removed row drops them. A failed Save keeps them for the retry.
  const slurpAccepted = useRef(new Set<SlurpMemorySetting>());
  // The same answers for the page, which says that Slurp's own switch follows with the next Save.
  const [slurpAgreed, setSlurpAgreed] = useState(false);
  // Questions still waiting for an answer, each shown under the Agents.
  const [slurpOffers, setSlurpOffers] = useState<SlurpOffer[]>([]);
  // The same list for code that goes on after an await, when the one it rendered with may be old.
  const openSlurpOffers = useRef<SlurpOffer[]>([]);
  const showSlurpOffers = (offers: SlurpOffer[]) => {
    openSlurpOffers.current = offers;
    setSlurpOffers(offers);
  };
  // Likewise what is saved now, for an answer that comes after the Save.
  const savedNow = useRef(savedGlobal);
  useEffect(() => {
    savedNow.current = savedGlobal;
  }, [savedGlobal]);
  // Bumped whenever a switch changes or the form is replaced, so an answer to an older question is not remembered.
  const slurpEpoch = useRef<Record<SlurpMemorySetting, number>>({ flavourFromAgents: 0, shareWithMemory: 0 });
  const forgetSlurp = (...settings: SlurpMemorySetting[]) => {
    for (const setting of settings.length ? settings : (Object.keys(slurpEpoch.current) as SlurpMemorySetting[])) {
      slurpEpoch.current[setting] += 1;
      slurpAccepted.current.delete(setting);
    }
    setSlurpAgreed(slurpAccepted.current.size > 0);
    for (const offer of openSlurpOffers.current) {
      if (!settings.length || settings.includes(offer.setting)) offer.answer(false);
    }
  };
  const slurpCopy = (setting: SlurpMemorySetting) =>
    setting === "flavourFromAgents"
      ? {
          title: localizeUi("ui.longTermMemory.memorysettings.slurpMemoryOfferTitle"),
          message: localizeUi("ui.longTermMemory.memorysettings.slurpMemoryOfferMessage"),
          failed: localizeUi("ui.longTermMemory.memorysettings.slurpMemoryOfferFailed"),
        }
      : {
          title: localizeUi("ui.longTermMemory.memorysettings.slurpAddOfferTitle"),
          message: localizeUi("ui.longTermMemory.memorysettings.slurpAddOfferMessage"),
          failed: localizeUi("ui.longTermMemory.memorysettings.slurpAddOfferFailed"),
        };
  const applySlurp = async (setting: SlurpMemorySetting) => {
    try {
      await requestHost("/slurp2/settings", "PATCH", { [setting]: true });
      toast.success(localizeUi("ui.longTermMemory.memorysettings.slurpSwitchedOn"));
    } catch {
      // The fixed text keeps saying that Long-Term Memory itself saved.
      toast.error(slurpCopy(setting).failed);
    }
  };
  /**
   * Asks once, as the switch turns on, whether to turn on Slurp's matching switch too. A yes waits for the Save that
   * turns Long-Term Memory's own switch on; given after that Save, it applies at once, as nothing is left to save.
   */
  const askSlurp = async (setting: SlurpMemorySetting) => {
    const epoch = slurpEpoch.current[setting];
    const outcome = await askSlurpMemories({
      setting,
      read: () => requestHost<Partial<Record<SlurpMemorySetting, boolean>>>("/slurp2/settings"),
      confirm: () =>
        slurpEpoch.current[setting] === epoch &&
        new Promise<boolean>((resolve) => {
          const offer: SlurpOffer = {
            setting,
            answer: (yes) => {
              showSlurpOffers(openSlurpOffers.current.filter((other) => other !== offer));
              resolve(yes);
            },
          };
          showSlurpOffers([...openSlurpOffers.current, offer]);
        }),
    });
    if (outcome !== "accepted" || slurpEpoch.current[setting] !== epoch) return;
    if (slurpSwitchOn(savedNow.current, setting)) return applySlurp(setting);
    slurpAccepted.current.add(setting);
    setSlurpAgreed(true);
  };

  // Reset reloads the forms, so the button that started it unmounts; focus returns to it once the form is back.
  const resetButton = useRef<HTMLButtonElement>(null);
  const focusResetAfterReload = useRef(false);
  useEffect(() => {
    if (!focusResetAfterReload.current || pending !== "" || !resetButton.current) return;
    focusResetAfterReload.current = false;
    if (document.activeElement === document.body) resetButton.current.focus();
  });

  /** Saves asked for while another ran. */
  const waitingSaves = useRef<((saved: boolean | Promise<boolean>) => void)[]>([]);
  /** True once everything is saved, which is also what leaving the page waits for. */
  const saveSettings = async (): Promise<boolean> => {
    if (savingRef.current) return new Promise((resolve) => waitingSaves.current.push(resolve));
    if (!globalDirty && !extractionDirty) return true;
    // A reset or maintenance run is replacing what this save would write over.
    if (maintenanceBusy || pending === "settings-reset") return false;
    // The server refuses it without naming the template, which may not even be open.
    const unwritten = extractionDirty && extractionFormState?.promptTemplates.find((item) => !item.prompt.trim());
    if (unwritten) {
      setActiveTab("extraction");
      toast.error(localizeUi("ui.longTermMemory.extractionprompttemplates.promptRequired"), {
        description: unwritten.name,
      });
      return false;
    }
    savingRef.current = true;
    setPending("global");
    setSaveFinished(false);
    // The edits the question would drop are being saved.
    setDiscardAsking(false);
    let rebuild: SettingsRebuildOutcome | null = null;
    let savedAfter = savedGlobal;
    let failure = "ui.longTermMemory.memorysettings.couldNotSaveMemorySettings";
    try {
      if (globalDirty && globalForm) {
        const submitted = globalForm;
        const response = await request<LtmGlobalSettings & { rebuild?: SettingsRebuildOutcome | null }>(
          "/settings",
          "PUT",
          globalPayload(submitted, savedGlobal),
        );
        const saved = settingsForm(response);
        savedAfter = saved;
        setSavedGlobal(saved);
        if (extractionDirty) failure = "ui.longTermMemory.memorysettings.extractionNotSaved";
        // Saving now awaits an index rebuild, so only clear the form when no newer edit
        // arrived while it was in flight; otherwise those edits stay dirty.
        setGlobalForm((current) => {
          if (!current || same(current, submitted)) return current && saved;
          // Keep Agents another writer added during the save, or the next Save would remove them.
          const arrived = Object.entries(saved.longTermMemoryPackageAccess).filter(
            ([id]) => !(id in submitted.longTermMemoryPackageAccess) && !(id in current.longTermMemoryPackageAccess),
          );
          return arrived.length
            ? {
                ...current,
                longTermMemoryPackageAccess: sortedAccess({
                  ...current.longTermMemoryPackageAccess,
                  ...Object.fromEntries(arrived),
                }),
              }
            : current;
        });
        await invalidateLtmQueries(queryClient, [queryKeys.settings, queryKeys.chatDefaults, queryKeys.status]);
        rebuild = response.rebuild ?? null;
      }
      if (extractionDirty && extractionFormState) {
        const submitted = extractionFormState;
        const saved = extractionForm(
          await request<LtmExtractionSettingsPatch>("/extraction-settings", "PUT", extractionPayload(submitted)),
        );
        setSavedExtraction(saved);
        // The global save can await a long index rebuild, so keep newer extraction edits
        // that arrived while this request was in flight instead of overwriting them.
        setExtractionFormState((current) => (current && same(current, submitted) ? saved : current));
        await invalidateLtmQueries(queryClient, [queryKeys.extractionSettings]);
      }
      if (rebuild?.status === "deferred") {
        toast.warning(
          localizeUi("ui.longTermMemory.memorysettings.memorySettingsSavedIndexRebuildFailed", {
            error: rebuild.error ?? "",
          }),
          { duration: 12_000 },
        );
      } else if (rebuild?.status === "complete") {
        toast.success(localizeUi("ui.longTermMemory.memorysettings.memorySettingsSavedIndexRebuilt"));
      } else {
        toast.success(localizeUi("ui.longTermMemory.memorysettings.memorySettingsSaved"));
      }
      // Slurp's Creators need their own switches too. The yes was asked when the switch turned on; it applies now
      // that the save has landed, and only for a switch the saved settings still have on.
      // A yes given while this save was in flight (the saved row still has the switch off) waits for the next one.
      for (const setting of [...slurpAccepted.current]) {
        if (!slurpSwitchOn(savedAfter, setting)) continue;
        slurpAccepted.current.delete(setting);
        await applySlurp(setting);
      }
      setSlurpAgreed(slurpAccepted.current.size > 0);
      setSaveFinished(true);
      return true;
    } catch (error) {
      toast.error(localizeUi(failure), { description: errorMessage(error, "") || undefined });
      return false;
    } finally {
      savingRef.current = false;
      setPending("");
      setFocusAfterSaveRequest((request) => request + 1);
    }
  };

  // By this render the page knows what the finished save covered, so only edits made during it are saved again.
  useEffect(() => {
    if (savingRef.current) return;
    for (const answer of waitingSaves.current.splice(0)) answer(saveFinished && saveSettings());
  });

  // Leaving with unsaved changes offers to save them here first.
  useEffect(() => {
    onSaveRequest?.(saveSettings);
    return () => onSaveRequest?.(null);
  });

  const discard = () => {
    if (savedGlobal) setGlobalForm(savedGlobal);
    if (savedExtraction) setExtractionFormState(savedExtraction);
    forgetSlurp();
    toast.success(localizeUi("ui.longTermMemory.memorysettings.changesDiscarded"));
    // An earlier save no longer describes the form, so focus goes to the tab.
    setSaveFinished(false);
    setFocusAfterSaveRequest((request) => request + 1);
  };

  /** True when `key` was refetched at or after `since`; a failed or paused refetch leaves the old data in the cache. */
  const refetchedSince = (key: readonly unknown[], since: number) => {
    const state = queryClient.getQueryState(key);
    return state?.status === "success" && state.dataUpdatedAt >= since;
  };

  const resetSettings = async () => {
    if (savingRef.current || pending !== "" || maintenanceBusy) return;
    setPending("settings-reset");
    setSaveFinished(false);
    focusResetAfterReload.current = true;
    try {
      const response = await request<{ rebuild?: SettingsRebuildOutcome | null }>("/settings/reset", "POST");
      const startedAt = Date.now();
      // The forms drop and refill only from settings fetched at or after now.
      setRefillSince(startedAt);
      setGlobalForm(null);
      setSavedGlobal(null);
      setExtractionFormState(null);
      setSavedExtraction(null);
      setRemovedAgent(null);
      forgetSlurp();
      await invalidateLtmQueries(queryClient, [
        queryKeys.settings,
        queryKeys.extractionSettings,
        queryKeys.chatDefaults,
        queryKeys.status,
      ]);
      const refreshedGlobal = queryClient.getQueryData<LtmGlobalSettings>(queryKeys.settings);
      const refreshedExtraction = queryClient.getQueryData<LtmExtractionSettingsPatch>(queryKeys.extractionSettings);
      if (
        refetchedSince(queryKeys.settings, startedAt) &&
        refetchedSince(queryKeys.extractionSettings, startedAt) &&
        refreshedGlobal &&
        refreshedExtraction
      ) {
        const nextGlobal = settingsForm(refreshedGlobal);
        setGlobalForm(nextGlobal);
        setSavedGlobal(nextGlobal);
        const nextExtraction = extractionForm(refreshedExtraction);
        setExtractionFormState(nextExtraction);
        setSavedExtraction(nextExtraction);
      }
      if (response.rebuild?.status === "deferred") {
        toast.warning(
          localizeUi("ui.longTermMemory.memorysettings.memorySettingsResetIndexRebuildFailed", {
            error: response.rebuild.error ?? "",
          }),
          { duration: 12_000 },
        );
      } else {
        toast.success(localizeUi("ui.longTermMemory.memorysettings.memorySettingsResetToDefaults"));
      }
    } catch (error) {
      toast.error(errorMessage(error, localizeUi("ui.longTermMemory.memorysettings.couldNotResetMemorySettings")));
    } finally {
      setPending("");
    }
  };
  // Delete all data reloads the forms, which shows the loading or error surface.
  // Every return keeps a <section> root and this keyed panel, so React keeps the panel
  // mounted and its running action keeps its busy state.
  const troubleshootingPanel = (hidden: boolean) => (
    <TroubleshootingPanel
      key="troubleshooting"
      props={props}
      hidden={hidden}
      open={troubleshootingOpen}
      onOpenChange={setTroubleshootingOpen}
      disabled={pending !== ""}
      onBusyChange={setMaintenanceBusy}
      onRunSetup={onRunSetup}
      onStartTour={onStartTour}
    />
  );
  const loadScreen = (surface: ReactNode) => (
    <section>
      {surface}
      {troubleshootingPanel(true)}
    </section>
  );

  // The form (and its connection field) mounts only once both settings have loaded.
  const formReady = Boolean(globalForm && extractionFormState);
  useEffect(() => {
    if (!openForConnection || !formReady) return;
    document.getElementById(extractionConnectionId)?.focus({ preventScroll: true });
    onOpenForConnectionHandled?.();
  }, [extractionConnectionId, formReady, onOpenForConnectionHandled, openForConnection]);
  // Activity's "Try other settings": the panel takes the focus itself once it is there.
  useEffect(() => {
    if (!tryRequest || !formReady) return;
    setTryTarget(tryRequest);
    setTryHandovers((count) => count + 1);
    setTryOpen(true);
    setActiveTab("recall");
    onTryRequestHandled?.();
  }, [formReady, onTryRequestHandled, tryRequest]);
  if (global.isError || extraction.isError)
    return loadScreen(
      <StatusSurface tone="danger">
        {localizeUi("ui.longTermMemory.memorysettings.couldNotLoadMemorySettings")}{" "}
        <RetryButton
          busy={global.isFetching || extraction.isFetching}
          onClick={() => {
            void global.refetch();
            void extraction.refetch();
          }}
        />
      </StatusSurface>,
    );
  if (global.isLoading || extraction.isLoading || !globalForm || !extractionFormState)
    return loadScreen(
      <StatusSurface busy>{localizeUi("ui.longTermMemory.memorysettings.loadingMemorySettings")}</StatusSurface>,
    );

  const busy = pending !== "" || maintenanceBusy;
  const busyActionProps = lockedActionProps(busy);
  // Only a save that went through sets the flag, a deferred-rebuild one included; Discard and Reset clear it.
  const saved = !dirty && saveFinished;
  // Pinned from the first edit until the outcome has been read, so "Saving…" and "Saved" don't leave the screen.
  const headerPinned = dirty || saved || pending === "global";
  // The budget alone limits a recall; the hint says about how many of this vault's memories it holds.
  const budgetFit = ltmRecallBudgetMemories(
    globalForm.longTermMemoryBudgetTokens,
    status.data?.indexes.averageMemoryTokens,
  );
  const sharingRows = Object.entries(globalForm.longTermMemoryPackageAccess);
  // ponytail: only the Agents this version knows can be added until the Engine lists every installed Agent that
  // reads memories; without the installed list, offer all of them.
  const addableAgents = LTM_PACKAGE_AGENTS.filter(
    (id) =>
      !(id in globalForm.longTermMemoryPackageAccess) &&
      (!installedPackages.data || installedPackages.data.some((item) => item.id === id)),
  );
  const ui = (key: string, values?: Record<string, string | number>) =>
    localizeUi(`ui.longTermMemory.memorysettings.${key}`, values);
  const automaticConnection = defaultAgentConnection
    ? ui("automaticNamed", { connection: connectionLabel(defaultAgentConnection) })
    : localizeUi("ui.longTermMemory.sourcesworkspace.automatic");

  const forms = { global: globalForm, extraction: extractionFormState };
  const savedForms = { global: savedGlobal ?? globalForm, extraction: savedExtraction ?? extractionFormState };
  const updateGlobal = (change: Partial<GlobalForm>) =>
    setGlobalForm(withoutHiddenEdits({ ...forms, global: { ...globalForm, ...change } }, savedForms).global);
  const updateExtraction = (change: Partial<ExtractionForm>) =>
    setExtractionFormState(
      withoutHiddenEdits({ ...forms, extraction: { ...extractionFormState, ...change } }, savedForms).extraction,
    );
  const defaults = defaultForms();
  const entries = settingEntries({
    t: localizeUi,
    locale,
    agentIds: [
      ...new Set([forms, savedForms, defaults].flatMap((copy) => Object.keys(copy.global.longTermMemoryPackageAccess))),
    ],
    agentName,
    connectionName: (id) => {
      if (!id) return automaticConnection;
      const connection = availableConnections.find((candidate) => candidate.id === id);
      return connection ? connectionLabel(connection) : ui("unavailableSavedConnection");
    },
  });
  const changed = new Map(changedSettings(entries, forms, savedForms).map((entry) => [entry.key, entry]));
  const undo = (key: string, printed = true): SettingUndo | null => {
    const entry = changed.get(key);
    return entry
      ? {
          was: printed ? entry.text(savedForms) : null,
          run: () => {
            const next = withoutHiddenEdits(entry.take(forms, savedForms), savedForms);
            setGlobalForm(next.global);
            setExtractionFormState(next.extraction);
          },
        }
      : null;
  };
  const undoPrompt = (mode: (typeof promptModes)[number]) => {
    const templateId = savedForms.extraction.activePromptTemplateIdsByMode[mode];
    return !templateId || extractionFormState.promptTemplates.some((template) => template.id === templateId)
      ? undo(`prompt-${mode}`)
      : null;
  };

  const style = globalForm.longTermMemoryRecallStyleBase;
  const styleName = localizeUi(recallStyleLabelKey(style));
  const moved = movedWeights(globalForm);
  const weightSlider = (key: RecallWeightKey, hint: string) => (
    <SliderRow
      label={localizeUi(weightLabelKeys[key])}
      hint={hint}
      undo={undo(key)}
      value={globalForm[key]}
      min={0}
      max={1}
      step={0.005}
      readout={weightText(localizeUi, key, globalForm[key])}
      onChange={(value) => setGlobalForm(applyWeight(globalForm, key, value))}
    />
  );
  const plural = (key: string, count: number, values?: Record<string, string>) =>
    ui(selectLtmPluralForm(locale, count) === "one" ? `${key}One` : key, {
      count: count.toLocaleString(locale),
      ...values,
    });
  const skippedWords = stopWordsFromText(globalForm.longTermMemoryStopWordsText).length;
  const edited = (...keys: string[]) => keys.some((key) => changed.has(key));
  const promptNames = promptModes.map((mode) => ({
    mode: localizeUi(promptModeLabelKeys[mode]),
    template: activeTemplate(extractionFormState, mode)?.name,
  }));
  const levelOptions = levels.map((value) => ({ value, label: localizeUi(levelLabelKeys[value]) }));
  const hideUnavailable = global.data?.hideImportedMessagesAvailable === false;
  const chatMemoriesMode = ltmChatMemoriesModeOf(extractionFormState);

  const closeTry = () => {
    setTryOpen(false);
    tryButton.current?.focus();
  };

  return (
    <section
      aria-labelledby={memorySettingsTitleId}
      data-ltm-surface="memory-settings"
      className="space-y-3"
      style={{
        containerName: "ltm-memory-settings",
        containerType: "inline-size",
      }}
    >
      <SettingsFormStyles />
      <div
        data-ltm-settings-header
        className={`flex flex-wrap items-center gap-2 py-1 ${headerPinned ? "sticky z-10 bg-[var(--marinara-editor-bg)]" : ""}`}
      >
        <h2 id={memorySettingsTitleId} className="text-base font-semibold">
          {ui("memorySettings")}
        </h2>
        {/* One save model for both tabs: the state word is always shown, Save is always there (aria-disabled while
            nothing changed), and Discard appears with the first edit. */}
        <span
          role="status"
          data-ltm-save-state={dirty ? "dirty" : saved ? "saved" : "clean"}
          className={`flex flex-1 items-center gap-1 text-xs ${dirty ? "font-semibold" : "text-[var(--muted-foreground)]"}`}
          style={dirty ? { color: accentTextColor } : undefined}
        >
          {saved ? <Check aria-hidden="true" size="0.875rem" /> : null}
          {ui(
            pending === "global"
              ? "saveStateSaving"
              : dirty
                ? "saveStateUnsaved"
                : saved
                  ? "saveStateSaved"
                  : "saveStateClean",
          )}
        </span>
        <div data-ltm-settings-actions className="flex gap-2">
          {dirty ? (
            <Button
              ref={discardButton}
              {...busyActionProps}
              onClick={() => {
                if (!busy) setDiscardAsking(true);
              }}
            >
              {ui("discardChanges")}
            </Button>
          ) : null}
          <Button
            primary
            {...lockedActionProps(busy || !dirty)}
            onClick={() => {
              if (!busy) void saveSettings();
            }}
          >
            {ui("saveSettings")}
          </Button>
        </div>
        {discardAsking && dirty ? (
          <AskBox
            data-ltm-discard-ask
            title={ui("discardUnsavedChanges")}
            text={ui("recallAndExtractionEditsWillBeLost")}
            confirmLabel={ui("discard")}
            cancelLabel={ui("keepEditing")}
            destructive
            onConfirm={discard}
            onCancel={() => {
              setDiscardAsking(false);
              discardButton.current?.focus();
            }}
          />
        ) : null}
        {trySummary && tryOpen && activeTab === "recall" ? (
          <p data-ltm-try-bar className="w-full pb-3 text-xs">
            {trySummary.text}{" "}
            <TextButton
              onClick={() => {
                const panel = document.querySelector<HTMLElement>("[data-ltm-try-panel]");
                panel?.scrollIntoView({ block: "start" });
                panel?.focus({ preventScroll: true });
              }}
            >
              {trySummary.link}
            </TextButton>
          </p>
        ) : null}
      </div>
      <p data-ltm-settings-reassurance className="pb-1 text-xs text-[var(--muted-foreground)]">
        {ui("settingsReassurance")}{" "}
        <TextButton
          ref={resetButton}
          data-ltm-reset-settings
          aria-haspopup="dialog"
          {...busyActionProps}
          onClick={() => {
            if (!busy) setResetOpen("all");
          }}
        >
          {ui("resetToDefaults")}
        </TextButton>
      </p>
      <div data-ltm-settings-tabs className="flex flex-wrap items-center justify-between gap-2">
        <Tabs<SettingsTab>
          label={ui("memorySettingsSections")}
          idPrefix="settings"
          {...joinedTabsProps}
          value={activeTab}
          onChange={setActiveTab}
          items={settingsTabs.map((tab) => ({
            id: tab.id,
            label: localizeUi(tab.labelKey),
            badge: dirtyTabs[tab.id] ? (
              <>
                <span aria-hidden="true" data-ltm-tab-dirty className="inline-flex">
                  <EditedChip />
                </span>
                <span className="sr-only"> {ui("tabUnsavedChanges")}</span>
              </>
            ) : undefined,
          }))}
        />
        {activeTab === "recall" ? (
          <Button
            ref={tryButton}
            data-ltm-try-toggle
            aria-expanded={tryOpen}
            style={pressedButtonStyle(tryOpen)}
            onClick={() => {
              if (tryOpen) closeTry();
              else setTryOpen(true);
            }}
          >
            <Search aria-hidden="true" size="0.875rem" />
            {localizeUi("ui.longTermMemory.trysettings.title")}
          </Button>
        ) : null}
      </div>

      <section
        id="settings-panel-recall"
        role="tabpanel"
        aria-labelledby="settings-tab-recall"
        hidden={activeTab !== "recall"}
      >
        <div data-ltm-try-open={tryOpen ? "" : undefined} className="space-y-3">
          {tryOpen ? (
            <TrySettingsPanel
              key={tryHandovers}
              active={activeTab === "recall"}
              chatId={props.chatId}
              target={tryTarget}
              onTargetTaken={() => setTryTarget(null)}
              form={globalForm}
              saved={savedForms.global}
              onClose={closeTry}
              onSummary={setTrySummary}
            />
          ) : null}
          <div data-ltm-form className="grid gap-3">
            <SettingsSection
              title={ui("everyReplySection")}
              description={ui("everyReplySectionHint")}
              data-ltm-recall-group="budget"
            >
              <NumberRow
                label={ui("recallBudgetTokens")}
                hint={
                  budgetFit ? (
                    // The open Try panel announces what the new budget brings up, so the hint stays quiet then.
                    <p aria-live={tryOpen ? "off" : "polite"} data-ltm-recall-budget-hint>
                      {plural("recallBudgetFit", budgetFit)}
                    </p>
                  ) : null
                }
                undo={undo("budget")}
                unit={ui("recallBudgetUnit")}
                value={globalForm.longTermMemoryBudgetTokens}
                integer
                min={RECALL_BUDGET_MIN}
                max={RECALL_BUDGET_MAX}
                step={128}
                onChange={(longTermMemoryBudgetTokens) => updateGlobal({ longTermMemoryBudgetTokens })}
              />
              <SliderRow
                label={ui("scoreThreshold")}
                hint={
                  globalForm.longTermMemoryScoreThreshold > 0
                    ? ui("matchStrictnessHint", { pct: Math.round(globalForm.longTermMemoryScoreThreshold * 100) })
                    : ui("matchStrictnessOff")
                }
                undo={undo("strictness")}
                value={globalForm.longTermMemoryScoreThreshold}
                min={0}
                max={LTM_RECALL_SCORE_THRESHOLD_CEILING}
                step={0.01}
                readout={strictnessText(localizeUi, globalForm.longTermMemoryScoreThreshold)}
                ends={[ui("scoreThresholdLooser"), ui("scoreThresholdStricter")]}
                onChange={(longTermMemoryScoreThreshold) => updateGlobal({ longTermMemoryScoreThreshold })}
              />
              <SwitchRow
                label={ui("includeResolvedMemories")}
                hint={ui("includeResolvedHint")}
                undo={undo("resolved")}
                checked={globalForm.longTermMemoryIncludeResolved}
                onChange={(longTermMemoryIncludeResolved) => updateGlobal({ longTermMemoryIncludeResolved })}
              />
            </SettingsSection>
            <SettingsSection
              title={ui("matchingSection")}
              description={ui("matchingSectionHint")}
              data-ltm-recall-group="matching"
            >
              <SelectRow<RecallPreset>
                controlId={recallStyleId}
                label={localizeUi("ui.longTermMemory.chatsettings.recallStyle")}
                chip={moved.length ? <Chip className="text-[0.6875rem] font-semibold">{ui("adjusted")}</Chip> : null}
                hint={localizeUi(recallStyleDescriptionKey(style))}
                undo={undo("style")}
                value={style}
                options={recallPresets.map((value) => ({ value, label: localizeUi(recallStyleLabelKey(value)) }))}
                onChange={(value) => setGlobalForm(applyRecallStyle(globalForm, value))}
              />
              {weightSlider("longTermMemorySemanticWeight", ui("meaningMatchHint"))}
              {weightSlider("longTermMemoryLexicalWeight", ui("exactWordsMatchHint"))}
              {weightSlider("longTermMemoryGraphWeight", ui("linkedMemoriesMatchHint"))}
              {weightSlider("longTermMemoryKeywordWeight", ui("storedKeywordsMatchHint"))}
              <div data-ltm-style-footer>
                <span className="text-xs text-[var(--muted-foreground)]">
                  {moved.length
                    ? plural("slidersMoved", moved.length, { style: styleName })
                    : ui("slidersAtStyle", { style: styleName })}
                </span>
                <Button
                  aria-haspopup="dialog"
                  data-ltm-reset-style
                  {...lockedActionProps(busy || !moved.length)}
                  onClick={() => {
                    if (!busy && moved.length) setResetOpen("style");
                  }}
                >
                  {ui("resetToStyle", { style: styleName })}
                </Button>
              </div>
            </SettingsSection>
            <FoldSection
              title={ui("wordingSection")}
              data-ltm-recall-advanced
              edited={edited("recent", "intro", "stopWords", "stopKeywords")}
              open={wordingOpen}
              onOpenChange={setWordingOpen}
              summary={
                <span>
                  {plural("wordingSummary", globalForm.longTermMemoryRecallContextMessages)} ·{" "}
                  {skippedWords ? plural("wordsSkipped", skippedWords) : ui("noWordsSkipped")}
                </span>
              }
            >
              <NumberRow
                label={ui("recentMessagesForRecall")}
                hint={ui("recentMessagesHint")}
                undo={undo("recent")}
                unit={ui("hideTailMessagesUnit")}
                value={globalForm.longTermMemoryRecallContextMessages}
                integer
                min={1}
                max={20}
                onChange={(longTermMemoryRecallContextMessages) =>
                  updateGlobal({ longTermMemoryRecallContextMessages })
                }
              />
              <TextRow
                label={ui("memoryContextInstructions")}
                hint={ui("recallPreambleHint")}
                undo={undo("intro", false)}
                maxLength={500}
                value={globalForm.longTermMemoryRecallPreamble}
                onChange={(longTermMemoryRecallPreamble) => updateGlobal({ longTermMemoryRecallPreamble })}
              />
              <TextRow
                label={ui("memoryStopWords")}
                hint={ui("stopWordsHint")}
                undo={undo("stopWords", false)}
                spellCheck={false}
                placeholder={ui("stopWordsPlaceholder")}
                value={globalForm.longTermMemoryStopWordsText}
                onChange={(longTermMemoryStopWordsText) => updateGlobal({ longTermMemoryStopWordsText })}
              />
              <SwitchRow
                label={ui("blockStopWordsInGeneratedKeywords")}
                hint={ui("stopWordsKeywordsHint")}
                undo={undo("stopKeywords")}
                checked={globalForm.longTermMemoryStopWordsFilterGenerated}
                onChange={(longTermMemoryStopWordsFilterGenerated) =>
                  updateGlobal({ longTermMemoryStopWordsFilterGenerated })
                }
              />
            </FoldSection>
            <SettingsSection
              title={ui("recallSharingGroup")}
              description={ui("sharingReadHint")}
              data-ltm-recall-group="sharing"
            >
              {sharingRows.length ? (
                <div className="text-xs">
                  {/* Each switch says its Agent and what it allows, so the headings are only for the eye. */}
                  <div aria-hidden="true" data-ltm-agent-head className="py-1 text-[var(--muted-foreground)]">
                    <span>{ui("otherAgentsAgent")}</span>
                    <span>{ui("sharingCanRead")}</span>
                    <span>{ui("sharingCanAdd")}</span>
                  </div>
                  <ul aria-label={ui("sharingTable")}>
                    {sharingRows.map(([id, access]) => {
                      const name = agentName(id);
                      const used = packageReaders.data?.readers.find((reader) => reader.caller === id);
                      const setAccess = (change: Partial<typeof access>, slurpSetting: SlurpMemorySetting) => {
                        updateGlobal({
                          longTermMemoryPackageAccess: {
                            ...globalForm.longTermMemoryPackageAccess,
                            [id]: { ...access, ...change },
                          },
                        });
                        if (id !== "slurp2") return;
                        forgetSlurp(slurpSetting);
                        if (change.read || change.add) void askSlurp(slurpSetting);
                      };
                      return (
                        <li key={id} data-ltm-sharing-agent={id} className="border-t border-[var(--border)] py-2">
                          <div data-ltm-agent-name className="min-w-0">
                            <span className="block text-sm font-medium">{name}</span>
                            <span className="block text-[var(--muted-foreground)]">
                              {used && (used.reads || used.added)
                                ? ui("sharingUsage", {
                                    reads: used.reads.toLocaleString(locale),
                                    memories: used.memories.toLocaleString(locale),
                                    added: used.added.toLocaleString(locale),
                                  })
                                : ui("sharingNotUsed")}
                            </span>
                          </div>
                          <div>
                            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2">
                              <Switch
                                data-ltm-switch="read"
                                aria-label={ui("sharingCanReadAgent", { name })}
                                checked={access.read}
                                onCheckedChange={(read) => setAccess({ read }, "flavourFromAgents")}
                              />
                              <AccessWord on={access.read} label={ui("sharingCanRead")} />
                            </label>
                          </div>
                          <div>
                            {ltmPackageCanAdd(id) ? (
                              <label className="inline-flex min-h-11 cursor-pointer items-center gap-2">
                                <Switch
                                  data-ltm-switch="add"
                                  aria-label={ui("sharingCanAddAgent", { name })}
                                  checked={access.add}
                                  onCheckedChange={(add) => setAccess({ add }, "shareWithMemory")}
                                />
                                <AccessWord on={access.add} label={ui("sharingCanAdd")} />
                              </label>
                            ) : (
                              <span className="text-[var(--muted-foreground)]">{ui("sharingNotOffered")}</span>
                            )}
                          </div>
                          <div>
                            <IconButton
                              icon={X}
                              label={ui("sharingRemoveAgent", { name })}
                              onClick={() => {
                                const { [id]: _removed, ...rest } = globalForm.longTermMemoryPackageAccess;
                                setRemovedAgent({
                                  id,
                                  access,
                                  slurp: id === "slurp2" ? [...slurpAccepted.current] : [],
                                });
                                if (id === "slurp2") forgetSlurp();
                                updateGlobal({ longTermMemoryPackageAccess: rest });
                                addAgentRef.current?.focus();
                              }}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : (
                <p className="py-3 text-sm text-[var(--muted-foreground)]">{ui("sharingEmpty")}</p>
              )}
              {/* A question takes no focus when it appears, so this region is what announces it. */}
              <div role="status" className="space-y-1 text-xs">
                {slurpOffers.map(({ setting, answer }) => (
                  <AskBox
                    key={setting}
                    data-ltm-slurp-offer={setting}
                    title={slurpCopy(setting).title}
                    text={slurpCopy(setting).message}
                    confirmLabel={ui("slurpMemoryOfferConfirm")}
                    cancelLabel={ui("slurpMemoryOfferCancel")}
                    focus={false}
                    onConfirm={() => answer(true)}
                    onCancel={() => answer(false)}
                  />
                ))}
                {slurpAgreed ? (
                  <p data-ltm-slurp-agreed className="flex items-center gap-1">
                    <Check aria-hidden="true" size="0.875rem" />
                    {ui("slurpAgreed")}
                  </p>
                ) : null}
                {removedAgent && !(removedAgent.id in globalForm.longTermMemoryPackageAccess) ? (
                  <p data-ltm-agent-removed>
                    {ui("agentRemoved", { agent: agentName(removedAgent.id) })}{" "}
                    <TextButton
                      aria-label={ui("undoAgentRemoved", { agent: agentName(removedAgent.id) })}
                      onClick={() => {
                        for (const setting of removedAgent.slurp) slurpAccepted.current.add(setting);
                        setSlurpAgreed(slurpAccepted.current.size > 0);
                        updateGlobal({
                          longTermMemoryPackageAccess: sortedAccess({
                            ...globalForm.longTermMemoryPackageAccess,
                            [removedAgent.id]: removedAgent.access,
                          }),
                        });
                        setFocusAgent(removedAgent.id);
                        setRemovedAgent(null);
                      }}
                    >
                      {ui("undo")}
                    </TextButton>
                  </p>
                ) : null}
              </div>
              <div className="space-y-2 py-2">
                <Button ref={addAgentRef} aria-expanded={addAgentOpen} onClick={() => setAddAgentOpen((open) => !open)}>
                  <Plus aria-hidden="true" size="0.875rem" />
                  {ui("sharingAddAgent")}
                </Button>
                {addAgentOpen ? (
                  addableAgents.length ? (
                    <div className="flex flex-wrap gap-2">
                      {addableAgents.map((id) => (
                        <Button
                          key={id}
                          onClick={() => {
                            updateGlobal({
                              longTermMemoryPackageAccess: sortedAccess({
                                ...globalForm.longTermMemoryPackageAccess,
                                [id]: { read: true, add: false },
                              }),
                            });
                            if (id === "slurp2") void askSlurp("flavourFromAgents");
                            setAddAgentOpen(false);
                            setFocusAgent(id);
                          }}
                        >
                          {agentName(id)}
                        </Button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-[var(--muted-foreground)]">{ui("sharingAllAdded")}</p>
                  )
                ) : null}
              </div>
            </SettingsSection>
          </div>
        </div>
      </section>

      <section
        id="settings-panel-extraction"
        role="tabpanel"
        aria-labelledby="settings-tab-extraction"
        hidden={activeTab !== "extraction"}
      >
        <div data-ltm-form className="grid gap-3">
          <SettingsSection title={ui("growingSection")} description={ui("growingSectionHint")}>
            <SelectRow
              data-ltm-chat-memories-field
              label={ui("memoriesFromChats")}
              hint={localizeUi(chatMemoriesDescriptionKey(chatMemoriesMode))}
              undo={undo("chatMemories")}
              value={chatMemoriesMode}
              options={chatMemoriesModes.map((mode) => ({
                value: mode,
                label: localizeUi(chatMemoriesLabelKey(mode)),
              }))}
              onChange={(mode) => updateExtraction(chatMemoriesFlags(mode))}
            >
              <ChatMemoriesSample mode={chatMemoriesMode} compact />
            </SelectRow>
            {extractionFormState.autoImportChatSources ? (
              <>
                <SelectRow
                  dependent
                  data-ltm-chat-read-from-field
                  label={localizeUi("ui.longTermMemory.chatsettings.readFrom")}
                  hint={localizeUi(chatReadFromDescriptionKey(extractionFormState.autoImportReadFrom))}
                  undo={undo("readFrom")}
                  value={extractionFormState.autoImportReadFrom}
                  options={chatReadFromOptions.map((option) => ({
                    value: option,
                    label: localizeUi(chatReadFromLabelKey(option)),
                  }))}
                  onChange={(autoImportReadFrom) => updateExtraction({ autoImportReadFrom })}
                />
                <NumberRow
                  dependent
                  label={ui("autoImportLeaveMessages")}
                  hint={ui("autoImportLeaveMessagesHint")}
                  undo={undo("leave")}
                  unit={ui("hideTailMessagesUnit")}
                  value={extractionFormState.autoImportLeaveMessages}
                  integer
                  min={0}
                  max={LTM_HIDE_TAIL_MESSAGES_MAX}
                  onChange={(autoImportLeaveMessages) => updateExtraction({ autoImportLeaveMessages })}
                />
              </>
            ) : null}
            <SwitchRow
              label={ui("hideImportedMessages")}
              hint={ui(
                hideUnavailable
                  ? "hideImportedMessagesUnavailable"
                  : globalForm.longTermMemoryHideImportedMessages
                    ? "hideImportedMessagesOnHint"
                    : "hideImportedMessagesOffHint",
              )}
              undo={undo("hide")}
              disabled={hideUnavailable}
              checked={globalForm.longTermMemoryHideImportedMessages}
              onChange={(longTermMemoryHideImportedMessages) => updateGlobal({ longTermMemoryHideImportedMessages })}
            />
            {globalForm.longTermMemoryHideImportedMessages && !hideUnavailable ? (
              <NumberRow
                dependent
                label={ui("hideTailMessages")}
                hint={ui("hideTailMessagesHint")}
                undo={undo("tail")}
                unit={ui("hideTailMessagesUnit")}
                value={globalForm.longTermMemoryHideTailMessages}
                integer
                min={0}
                max={LTM_HIDE_TAIL_MESSAGES_MAX}
                onChange={(longTermMemoryHideTailMessages) => updateGlobal({ longTermMemoryHideTailMessages })}
              />
            ) : null}
          </SettingsSection>
          <SettingsSection title={ui("extractionModelGroup")} description={ui("extractionModelHint")}>
            <SelectRow
              data-ltm-connection-field
              controlId={extractionConnectionId}
              label={ui("extractionConnection")}
              hint={ui("extractionConnectionHint")}
              undo={undo("connection")}
              value={extractionFormState.connectionId ?? ""}
              options={[
                { value: "", label: automaticConnection },
                ...(connections.data &&
                extractionFormState.connectionId &&
                !availableConnections.some((connection) => connection.id === extractionFormState.connectionId)
                  ? [{ value: extractionFormState.connectionId, label: ui("unavailableSavedConnection") }]
                  : []),
                ...availableConnections.map((connection) => ({
                  value: connection.id,
                  label: connectionLabel(connection),
                })),
              ]}
              onChange={(connectionId) => updateExtraction({ connectionId: connectionId || null })}
            >
              <WhatModelButton />
              {extractionFormState.autoImportChatSources &&
              !extractionFormState.connectionId &&
              autoImportNeedsConnection(autoImportEvents.data?.events ?? []) ? (
                <StatusSurface tone="warning" compact data-ltm-connection-warning>
                  <span className="min-w-0 flex-1">{ui("autoImportNeedsConnection")}</span>
                  <Button onClick={() => document.getElementById(extractionConnectionId)?.focus()}>
                    {ui("autoImportChooseConnection")}
                  </Button>
                </StatusSurface>
              ) : null}
              {connections.isError ? (
                <StatusSurface tone="danger">
                  {ui("couldNotLoadLanguageConnections")}{" "}
                  <RetryButton busy={connections.isFetching} onClick={() => void connections.refetch()} />
                </StatusSurface>
              ) : null}
            </SelectRow>
            <SwitchRow
              label={ui("aiKeywordExtraction")}
              hint={ui("aiKeywordExtractionHint")}
              undo={undo("keywords")}
              checked={extractionFormState.aiKeywordExtraction}
              onChange={(aiKeywordExtraction) => updateExtraction({ aiKeywordExtraction })}
            />
            <SwitchRow
              label={ui("useExtractionAgentOnGameMode")}
              hint={ui("gameModeHint")}
              undo={undo("game")}
              checked={extractionFormState.useExtractionAgentOnGameMode}
              onChange={(useExtractionAgentOnGameMode) => updateExtraction({ useExtractionAgentOnGameMode })}
            />
          </SettingsSection>
          <FoldSection
            title={ui("promptsSection")}
            data-ltm-extraction-prompts
            edited={
              edited(...promptModes.map((mode) => `prompt-${mode}`)) ||
              !same(extractionFormState.promptTemplates, savedForms.extraction.promptTemplates)
            }
            open={promptsOpen}
            onOpenChange={setPromptsOpen}
            note={ui("promptsNote")}
            summary={
              <span>
                {promptNames.some(({ template }) => template)
                  ? promptNames
                      .map(({ mode, template }) =>
                        ui("promptsSummaryMode", { mode, template: template ?? ui("promptsBuiltIn") }),
                      )
                      .join(" · ")
                  : ui("promptsSummary")}
              </span>
            }
          >
            <ExtractionPromptTemplates
              value={extractionFormState}
              onChange={setExtractionFormState}
              undo={undoPrompt}
            />
          </FoldSection>
          <FoldSection
            title={ui("modelTuning")}
            data-ltm-extraction-advanced
            edited={edited("effort", "verbosity", "maxOutput", "temperature", "maxSource", "cutOff")}
            open={tuningOpen}
            onOpenChange={setTuningOpen}
            note={ui(extractionFormState.finishCutOffAnswers ? "tuningNoteFinish" : "tuningNote", {
              source: extractionFormState.maxSourceTokens.toLocaleString(locale),
              output: extractionFormState.maxOutputTokens.toLocaleString(locale),
            })}
            summary={
              <span>
                {ui("tuningSummary", {
                  effort: localizeUi(levelLabelKeys[extractionFormState.reasoningEffort]),
                  verbosity: localizeUi(levelLabelKeys[extractionFormState.verbosity]),
                  temperature: extractionFormState.temperature.toLocaleString(locale),
                })}
              </span>
            }
          >
            <SelectRow
              label={ui("reasoningEffort")}
              hint={ui("reasoningEffortHint")}
              undo={undo("effort")}
              value={extractionFormState.reasoningEffort}
              options={levelOptions}
              onChange={(reasoningEffort) => updateExtraction({ reasoningEffort })}
            />
            <SelectRow
              label={ui("verbosity")}
              hint={ui("verbosityHint")}
              undo={undo("verbosity")}
              value={extractionFormState.verbosity}
              options={levelOptions}
              onChange={(verbosity) => updateExtraction({ verbosity })}
            />
            <NumberRow
              label={ui("maximumOutputTokens")}
              hint={ui("maxOutputHint")}
              undo={undo("maxOutput")}
              unit={ui("recallBudgetUnit")}
              value={extractionFormState.maxOutputTokens}
              integer
              min={512}
              max={32768}
              step={256}
              onChange={(maxOutputTokens) => updateExtraction({ maxOutputTokens })}
            />
            <NumberRow
              label={ui("temperature")}
              hint={ui("temperatureHint")}
              undo={undo("temperature")}
              value={extractionFormState.temperature}
              min={0}
              max={2}
              step={0.1}
              onChange={(temperature) => updateExtraction({ temperature })}
            />
            <NumberRow
              label={ui("maximumSourceTokens")}
              hint={ui("maxSourceHint")}
              undo={undo("maxSource")}
              unit={ui("recallBudgetUnit")}
              value={extractionFormState.maxSourceTokens}
              integer
              min={128}
              max={65536}
              step={128}
              onChange={(maxSourceTokens) => updateExtraction({ maxSourceTokens })}
            />
            <SwitchRow
              label={ui("finishCutOffAnswers")}
              hint={ui("finishCutOffHint")}
              undo={undo("cutOff")}
              checked={extractionFormState.finishCutOffAnswers}
              onChange={(finishCutOffAnswers) => updateExtraction({ finishCutOffAnswers })}
            />
          </FoldSection>
        </div>
      </section>

      {troubleshootingPanel(false)}
      {resetOpen === "style" ? (
        <ResetSettingsDialog
          title={ui("resetStyleTitle", { style: styleName })}
          text={ui("resetStyleText")}
          nextLabel={styleName}
          rows={moved.map((key) => ({
            key,
            label: localizeUi(weightLabelKeys[key]),
            now: weightText(localizeUi, key, globalForm[key]),
            next: weightText(localizeUi, key, presetWeights(style)[key]),
          }))}
          confirmLabel={plural("resetSliders", moved.length)}
          onConfirm={() => {
            setResetOpen(null);
            setGlobalForm(applyRecallStyle(globalForm, style));
            // The button that opened the dialog has nothing left to reset; the style it reset to is right above it.
            requestAnimationFrame(() => document.getElementById(recallStyleId)?.focus());
          }}
          onClose={() => setResetOpen(null)}
        />
      ) : null}
      {resetOpen === "all"
        ? ((rows) => (
            <ResetSettingsDialog
              title={ui(rows.length ? "resetMemorySettings" : "resetNothing")}
              text={
                rows.length
                  ? `${plural("resetMemorySettingsDescription", rows.length)}${dirty ? ` ${ui("resetDropsEdits")}` : ""}`
                  : ui(dirty ? "resetNothingUnsaved" : "resetNothingText")
              }
              nextLabel={ui("resetColumnDefault")}
              rows={rows}
              confirmLabel={ui("resetSettings")}
              destructive
              onConfirm={() => {
                setResetOpen(null);
                void resetSettings();
              }}
              onClose={() => setResetOpen(null)}
            />
          ))(
            resetRows({
              t: localizeUi,
              entries,
              saved: savedForms,
              global: global.data,
              extraction: extraction.data,
            }),
          )
        : null}
    </section>
  );
}

/** What an Agent's switch is set to, with what it allows where there is no room for the column headings. */
function AccessWord({ on, label }: { on: boolean; label: string }) {
  return (
    <span aria-hidden="true" className="inline-flex items-center gap-1">
      <span data-ltm-agent-column>{label}</span>
      <OnOff on={on} />
    </span>
  );
}
