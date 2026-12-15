import { useEffect, useLayoutEffect, useRef, useState, type HTMLAttributes, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowLeft,
  CircleHelp,
  Map as MapIcon,
  MessageCircle,
  Pencil,
  Plus,
  RefreshCw,
  Settings2,
  Sparkles,
  TriangleAlert,
  RotateCcw,
  Upload,
} from "lucide-react";
import { errorMessage, queryKeys, request, statusQueryOptions } from "./api";
import {
  clearLtmOpenRequest,
  peekLtmOpenNoteId,
  peekLtmOpenOperationId,
  peekLtmOpenRequest,
} from "./auto-import-status";
import { useReadingNow } from "./auto-import-hooks";
import { labelKeys, localizedLabel } from "./display-labels";
import { LongTermMemoryNavigation } from "./LongTermMemoryNavigation";
import {
  Button,
  IconButton,
  InfoPopover,
  Spinner,
  StatusSurface,
  UnsavedChangesDialog,
  confirm,
  lockedActionProps,
} from "./shared-controls";
import type {
  CapabilityProps,
  LongTermMemoryDestination,
  LongTermMemoryDestinationProps,
  LtmRecoveryHandoff,
  SourceTab,
} from "./types";
import { useLtmTranslation } from "./localization";
import { Onboarding } from "./Onboarding";
import { readSetupProgress, readTourProgress, readWhatsNewSeen, writeWhatsNewSeen } from "./onboarding/progress";
import { SetupSprite } from "./onboarding/Sprite";
import { Tour } from "./onboarding/Tour";
import { LTM_TOUR_STOPS } from "./onboarding/tour-stops";
import { WhatsNew } from "./onboarding/WhatsNew";
import MemoryVault from "./vault/MemoryVault";
import ReviewQueue from "./review/ReviewQueue";
import SourcesWorkspace from "./sources/SourcesWorkspace";
import ActivityPage from "./settings/ActivityPage";
import MemorySettings from "./settings/MemorySettings";

const destinations = {
  vault: MemoryVault,
  review: ReviewQueue,
  sources: SourcesWorkspace,
  activity: ActivityPage,
  settings: MemorySettings,
} as const;
const destinationLabelKeys: Record<LongTermMemoryDestination, string> = {
  vault: "ui.longTermMemory.longtermmemorynavigation.memoryVault",
  review: "ui.longTermMemory.longtermmemorynavigation.reviewQueue",
  sources: "ui.longTermMemory.longtermmemorynavigation.sources",
  activity: "ui.longTermMemory.longtermmemorynavigation.activity",
  settings: "ui.longTermMemory.longtermmemorynavigation.memorySettings",
};

/** The help button opens setup and the tour, so both hand focus back to it. */
const focusHelpButton = () =>
  document.querySelector<HTMLElement>("[data-ltm-onboarding-help]")?.focus({ preventScroll: true });

/** Closes a header menu on Escape or on a press outside it. */
function useMenuDismiss(open: boolean, menuRef: RefObject<HTMLElement | null>, dismiss: () => void) {
  const dismissRef = useRef(dismiss);
  dismissRef.current = dismiss;
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      // An open menu's panel is drawn on the page body, outside its trigger's box.
      if ((event.target as Element).closest?.("[data-ltm-header-menu]")) return;
      if (!menuRef.current?.contains(event.target as Node)) dismissRef.current();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismissRef.current();
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuRef, open]);
}

/**
 * A header button's drop-down. The Engine draws the header as its own layer below the page, so a panel left inside it
 * is painted under the page's fields; this one is drawn on the page body, pinned under its trigger's right edge.
 */
function HeaderMenu({
  anchorRef,
  ...rest
}: { anchorRef: RefObject<HTMLElement | null> } & HTMLAttributes<HTMLDivElement>) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ top: number; right: number } | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const rect = anchorRef.current?.getBoundingClientRect();
      if (rect) setPlace({ top: rect.bottom + 8, right: Math.max(8, window.innerWidth - rect.right) });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [anchorRef]);
  // The panel no longer follows its trigger in the page, so the keyboard is moved into it.
  const placed = place !== null;
  useEffect(() => {
    if (placed) panelRef.current?.querySelector<HTMLElement>("button, a[href]")?.focus({ preventScroll: true });
  }, [placed]);
  return createPortal(
    <div
      ref={panelRef}
      data-ltm-header-menu
      {...rest}
      style={{
        top: place?.top ?? 0,
        right: place?.right ?? 0,
        visibility: place ? undefined : "hidden",
        maxWidth: "calc(100vw - 1rem)",
        maxHeight: `calc(100vh - ${(place?.top ?? 0) + 8}px)`,
      }}
      className="mari-editor-panel fixed z-[100] w-72 overflow-auto p-2 text-[var(--marinara-editor-text)] shadow-lg"
    />,
    document.body,
  );
}

export function LongTermMemoryDetail({ props }: { props: CapabilityProps }) {
  const { t: localizeUi } = useLtmTranslation();
  const backToAgentsLabel = localizeUi("ui.longTermMemory.longtermmemorydetail.backToAgents");
  const addMemoriesLabel = localizeUi("ui.longTermMemory.longtermmemorydetail.addMemories");
  const status = useQuery(statusQueryOptions);
  const pendingDrafts = useQuery({
    queryKey: queryKeys.pendingDrafts,
    queryFn: () => request<{ count: number; mutations?: number; drafts?: number }>("/drafts/pending-count"),
  });
  // Chat Settings can ask for the Review Queue or the Extraction settings; the request is read once, on open.
  const [destination, setDestination] = useState<LongTermMemoryDestination>(() => {
    const target = peekLtmOpenRequest();
    return target === "review" || target === "sources" || target === "activity"
      ? target
      : target === "extraction"
        ? "settings"
        : "vault";
  });
  const [openForConnection, setOpenForConnection] = useState(() => peekLtmOpenRequest() === "extraction");
  // The chat drawer's "Set up" chip asks for setup: the stage opens over the Vault.
  const [setupOpen, setSetupOpen] = useState(() => peekLtmOpenRequest() === "setup");
  const [setupProgress, setSetupProgress] = useState(readSetupProgress);
  const [tourOpen, setTourOpen] = useState(false);
  const [tourStopId, setTourStopId] = useState<string | null>(null);
  const reading = useReadingNow();
  const [tourDone, setTourDone] = useState(() => readTourProgress() === "done");
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const helpMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    clearLtmOpenRequest();
    // Someone who has not finished setup gets setup, never the 1.6 news.
    if (readSetupProgress() !== "done") writeWhatsNewSeen();
  }, []);
  // The one-time "What's new" opens once the workspace is ready and nothing else holds the stage.
  useEffect(() => {
    if (status.isSuccess && setupProgress === "done" && !setupOpen && !tourOpen && !readWhatsNewSeen())
      setWhatsNewOpen(true);
  }, [status.isSuccess, setupProgress, setupOpen, tourOpen]);
  const [activationPending, setActivationPending] = useState(false);
  const [repairPending, setRepairPending] = useState(false);
  // Pending controls stay focusable (aria-disabled, not `disabled`); these refs make their handlers ignore input meanwhile.
  const activationBusyRef = useRef(false);
  const repairBusyRef = useRef(false);
  const [repairResult, setRepairResult] = useState<{ text: string; tone: "neutral" | "success" | "danger" } | null>(
    null,
  );
  const [addOpen, setAddOpen] = useState(false);
  const addMenuRef = useRef<HTMLDivElement>(null);
  const addTriggerRef = useRef<HTMLButtonElement>(null);
  const [createMemoryRequest, setCreateMemoryRequest] = useState<number | null>(null);
  const [destinationDirty, setDestinationDirty] = useState(false);
  const destinationSaveRef = useRef<(() => Promise<boolean>) | null>(null);
  const navigationSaveInFlightRef = useRef(false);
  const [navigationSaveInFlight, setNavigationSaveInFlight] = useState(false);
  const [navigationPrompt, setNavigationPrompt] = useState<string | null>(null);
  const [navigationSaveFailed, setNavigationSaveFailed] = useState(false);
  const navigationResolveRef = useRef<((allow: boolean) => void) | null>(null);
  // A recalled memory opened from Chat Settings arrives as a "memory" open request: the Vault opens on it.
  const [openedNoteId, setOpenedNoteId] = useState<string | null>(() => peekLtmOpenNoteId());
  const [reviewSourceNoteId, setReviewSourceNoteId] = useState<string | null>(null);
  const [recoveryHandoff, setRecoveryHandoff] = useState<LtmRecoveryHandoff | null>(null);
  const [requestedSource, setRequestedSource] = useState<{
    key: number;
    source: SourceTab;
    sourceNoteId?: string;
  } | null>(null);
  const [selectedSource, setSelectedSource] = useState<SourceTab>("messages");
  const [openActivityMemoryId, setOpenActivityMemoryId] = useState<string | null>(null);
  // The chat drawer's "Open in Activity" arrives as an "activity" open request carrying the recall attempt.
  const [openActivityOperationId, setOpenActivityOperationId] = useState<string | null>(() => peekLtmOpenOperationId());
  const Destination = destinations[destination];
  const destinationLabel = (value: LongTermMemoryDestination) => localizeUi(destinationLabelKeys[value]);

  useMenuDismiss(addOpen, addMenuRef, () => {
    setAddOpen(false);
    addTriggerRef.current?.focus();
  });
  useMenuDismiss(helpOpen, helpMenuRef, () => {
    setHelpOpen(false);
    focusHelpButton();
  });
  useEffect(() => {
    props.onDirtyChange?.(destinationDirty);
    return () => props.onDirtyChange?.(false);
  }, [destinationDirty, props.onDirtyChange]);
  // A Reindex result belongs to the screen it ran on; every way of leaving that screen clears it.
  useEffect(() => setRepairResult(null), [destination]);

  const confirmDestinationChange = async (next: string) => {
    if (!destinationDirty) return true;
    if (destinationSaveRef.current) {
      return new Promise<boolean>((resolve) => {
        navigationResolveRef.current?.(false);
        navigationResolveRef.current = resolve;
        setNavigationSaveFailed(false);
        setNavigationPrompt(next);
      });
    }
    return confirm(
      props,
      localizeUi("ui.longTermMemory.longtermmemorydetail.discardUnsavedChanges"),
      localizeUi("ui.longTermMemory.longtermmemorydetail.unsavedChangesLostBeforeOpening", { destination: next }),
      localizeUi("ui.longTermMemory.memoryvault.discardAndContinue"),
      true,
    );
  };
  const finishNavigationPrompt = async (decision: "save" | "discard" | "stay") => {
    // The dialog's buttons stay focusable with `aria-disabled` while a save runs; this ignores
    // them, and Escape, until it ends.
    if (navigationSaveInFlightRef.current) return;
    if (decision === "save") {
      navigationSaveInFlightRef.current = true;
      setNavigationSaveInFlight(true);
      setNavigationSaveFailed(false);
      try {
        // A failed save keeps the dialog open; its own errors sit behind the modal, so say so here.
        if (!(await destinationSaveRef.current?.())) {
          setNavigationSaveFailed(true);
          return;
        }
      } catch {
        setNavigationSaveFailed(true);
        return;
      } finally {
        navigationSaveInFlightRef.current = false;
        setNavigationSaveInFlight(false);
      }
    }
    const resolve = navigationResolveRef.current;
    navigationResolveRef.current = null;
    setNavigationPrompt(null);
    resolve?.(decision !== "stay");
  };
  const selectDestination = async (next: LongTermMemoryDestination) => {
    if (next === destination) return true;
    if (!(await confirmDestinationChange(destinationLabel(next)))) return false;
    setDestinationDirty(false);
    if (next === "review") setReviewSourceNoteId(null);
    if (next === "vault") setOpenedNoteId(null);
    if (next !== "vault") setRecoveryHandoff(null);
    setAddOpen(false);
    setDestination(next);
    return true;
  };
  const close = async () => {
    if (!(await confirmDestinationChange(localizeUi("ui.longTermMemory.longtermmemorydetail.agents")))) return;
    setDestinationDirty(false);
    props.onDirtyChange?.(false);
    props.onClose?.();
  };
  const closeWhatsNew = () => {
    setWhatsNewOpen(false);
    requestAnimationFrame(focusHelpButton);
  };
  const runSetup = () => {
    setHelpOpen(false);
    setSetupOpen(true);
  };
  // The host's unsaved-changes prompt cannot show above the tour's modal layer, so unsaved edits are
  // settled by leaving for the Vault before the tour opens; nothing can be edited during it.
  const startTour = async () => {
    setHelpOpen(false);
    setAddOpen(false);
    if (destinationDirty) {
      // selectDestination does not ask when the Vault is already open, so ask here.
      if (destination !== "vault") {
        if (!(await selectDestination("vault"))) return;
      } else {
        if (!(await confirmDestinationChange(destinationLabel("vault")))) return;
        setDestinationDirty(false);
      }
    }
    setTourOpen(true);
  };
  const openMemory = async (noteId: string) => {
    if (!(await confirmDestinationChange(destinationLabel("vault")))) return;
    setRecoveryHandoff(null);
    setOpenedNoteId(noteId);
    setDestinationDirty(false);
    setDestination("vault");
  };
  const openReview = async (sourceNoteId?: string) => {
    // Already on Review with nothing new to show: keep its unsaved work and do not ask.
    if (destination === "review" && !sourceNoteId) return true;
    if (!(await confirmDestinationChange(destinationLabel("review")))) return false;
    setDestinationDirty(false);
    setReviewSourceNoteId(sourceNoteId ?? null);
    setDestination("review");
    return true;
  };
  const recoverCandidate: NonNullable<LongTermMemoryDestinationProps["onRecoverCandidate"]> = async (
    candidate,
    scope,
    modes,
    rejectedSuggestionId,
  ) => {
    if (!(await confirmDestinationChange(destinationLabel("vault")))) return;
    setOpenedNoteId(null);
    setRecoveryHandoff({
      key: Date.now(),
      candidate,
      scope,
      modes,
      rejectedSuggestionId,
    });
    setDestinationDirty(false);
    setDestination("vault");
  };
  const openSources = async (source?: SourceTab, sourceNoteId?: string) => {
    if (!(await confirmDestinationChange(destinationLabel("sources")))) return false;
    setDestinationDirty(false);
    setAddOpen(false);
    if (source) {
      setRequestedSource({ key: Date.now(), source, sourceNoteId });
      setSelectedSource(source);
    }
    setDestination("sources");
    return true;
  };
  const openActivity = async (memoryId: string) => {
    if (!(await confirmDestinationChange(destinationLabel("activity")))) return;
    setDestinationDirty(false);
    setOpenActivityMemoryId(memoryId);
    setOpenActivityOperationId(null);
    setDestination("activity");
  };
  // Activity's "Open Recall settings": Memory Settings opens on its Recall tab, which takes focus once it has drawn.
  const openRecallSettings = async () => {
    if (!(await selectDestination("settings"))) return;
    let frames = 0;
    const focusTab = () => {
      const tab = document.getElementById("settings-tab-recall");
      if (tab) tab.focus({ preventScroll: true });
      else if (frames++ < 600) requestAnimationFrame(focusTab);
    };
    requestAnimationFrame(focusTab);
  };
  // Review's "Choose a model": the request the Activity card makes, Memory Settings on Extraction with the model select focused.
  // The request is set first because Memory Settings picks its starting tab when it mounts.
  const openExtractionSettings = async () => {
    setOpenForConnection(true);
    if (!(await selectDestination("settings"))) setOpenForConnection(false);
  };
  const indexHealth = status.data?.indexes;
  const savedMemoryCount = status.data?.notes.savedMemories ?? 0;
  const health =
    indexHealth?.rebuildState === "building"
      ? "building"
      : indexHealth?.rebuildState === "failed"
        ? "failed"
        : indexHealth?.health;
  const healthLabel = localizedLabel(health ?? "not_built", localizeUi, labelKeys.health);
  const emptyUnbuiltVault = health === "not_built" && savedMemoryCount === 0;
  const needsHealthAttention = ["building", "degraded", "stale", "corrupt", "failed"].includes(health ?? "");
  const embeddingsNeedAttention = indexHealth?.embeddingsAvailable === false && savedMemoryCount > 0;
  const healthTone = !status.data
    ? "bg-[var(--muted-foreground)]"
    : health === "healthy"
      ? "bg-[var(--marinara-editor-accent)]"
      : health === "corrupt" || health === "failed"
        ? "bg-[var(--destructive)]"
        : "bg-[var(--marinara-editor-accent)] opacity-50";
  const healthNeedsDangerTone = health === "corrupt" || health === "failed";
  const indexedChunks = status.data?.indexes.chunkCount ?? "--";
  const repairRecall = async () => {
    const running = { text: localizeUi("ui.longTermMemory.longtermmemorydetail.reindexing"), tone: "neutral" as const };
    // Leaving the screen clears the running surface, and the run's outcome is then not shown on another screen.
    const finish = (result: { text: string; tone: "success" | "danger" }) =>
      setRepairResult((current) => (current === running ? result : current));
    if (repairBusyRef.current) return;
    repairBusyRef.current = true;
    setRepairPending(true);
    setRepairResult(running);
    try {
      await request("/repair", "POST", { actions: ["rebuild_indexes"] });
      finish({ text: localizeUi("ui.longTermMemory.longtermmemorydetail.reindexComplete"), tone: "success" });
      await status.refetch();
    } catch (error) {
      finish({
        text: errorMessage(error, localizeUi("ui.longTermMemory.longtermmemorydetail.reindexFailed")),
        tone: "danger",
      });
    } finally {
      repairBusyRef.current = false;
      setRepairPending(false);
    }
  };
  const repairButton = () => (
    <Button {...lockedActionProps(repairPending)} onClick={() => void repairRecall()}>
      {repairPending ? <Spinner size="0.75rem" /> : <RefreshCw aria-hidden="true" size="0.75rem" />}
      {localizeUi("ui.longTermMemory.longtermmemorydetail.reindexRecall")}
    </Button>
  );
  const healthInfo = (
    <div className="space-y-2">
      <strong className="block text-[var(--marinara-editor-text)]">{healthLabel}</strong>
      <p>
        {indexedChunks} {localizeUi("ui.longTermMemory.longtermmemorydetail.indexedChunks")}
      </p>
      {indexHealth?.embeddingsAvailable === false && savedMemoryCount > 0 ? (
        <p>{localizeUi("ui.longTermMemory.longtermmemorydetail.savedButNotSearchable")}</p>
      ) : null}
      {indexHealth?.rebuildState === "failed" ? (
        <p className="text-[var(--destructive)]">
          {localizeUi("ui.longTermMemory.longtermmemorydetail.semanticRecallUnavailable")}
        </p>
      ) : null}
      {indexHealth?.embeddingSource ? (
        <p>
          {localizeUi("ui.longTermMemory.longtermmemorydetail.embeddingSource", {
            source: indexHealth.embeddingSource,
          })}
        </p>
      ) : null}
      {indexHealth?.embeddingSource &&
      indexHealth.indexedEmbeddingSource &&
      indexHealth.embeddingsAvailable === false ? (
        <p>
          {localizeUi("ui.longTermMemory.activityview.embeddingSourceChanged", {
            indexed: indexHealth.indexedEmbeddingSource,
            current: indexHealth.embeddingSource,
          })}
        </p>
      ) : null}
      <p>{localizeUi("ui.longTermMemory.longtermmemorydetail.embeddingSourceHelp")}</p>
      {repairButton()}
    </div>
  );
  // The result sits under the health banners, not inside them: a successful reindex can clear the
  // banner that held the button. The busy surface stays mounted into a success, so the result is
  // read as a change; a failure mounts its own alert.
  const repairStatus = repairResult ? (
    <StatusSurface
      key={repairResult.tone === "danger" ? "failed" : "status"}
      tone={repairResult.tone}
      busy={repairResult.tone === "neutral"}
      data-ltm-reindex-result={repairResult.tone === "neutral" ? "pending" : repairResult.tone}
    >
      {repairResult.text}
    </StatusSurface>
  ) : null;
  const chatLabel = props.chatName ?? localizeUi("ui.longTermMemory.longtermmemorydetail.thisChat");
  const connectedChat = Boolean(props.chatId);
  const activeChat = connectedChat && props.enabledForChat === true;
  const enableForOnboarding = async () => {
    if (!props.onEnabledForChatChange || activationBusyRef.current) return false;
    activationBusyRef.current = true;
    setActivationPending(true);
    try {
      await props.onEnabledForChatChange(true);
      return true;
    } catch (error) {
      toast.error(errorMessage(error, localizeUi("ui.longTermMemory.longtermmemorydetail.couldNotUpdateThisChat")));
      return false;
    } finally {
      activationBusyRef.current = false;
      setActivationPending(false);
    }
  };
  // With no chat open there is nothing to switch, so the state is a small chip in the header, not a panel in the body.
  const noChatLabel = localizeUi("ui.longTermMemory.longtermmemorydetail.noChatOpen");
  const noChatChip = connectedChat ? null : (
    <span
      role="status"
      data-ltm-surface="activation-chip"
      data-ltm-activation="no-chat"
      aria-label={noChatLabel}
      title={noChatLabel}
      className="flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--border)] px-3 text-xs text-[var(--marinara-editor-muted)]"
      style={{ minHeight: "2rem" }}
    >
      <MessageCircle aria-hidden="true" size="0.875rem" className="shrink-0" />
      {/* Like the Add label: the icon alone on a narrow header (the Engine header sits outside the container query). */}
      <span data-ltm-no-chat-label className={props.engineHeader ? "hidden md:inline" : "hidden"}>
        {noChatLabel}
      </span>
    </span>
  );

  // The tour's reading stop previews the chip as a still frame when Mari is idle, so it has something to ring.
  const readingChipShown = reading || (tourOpen && tourStopId === "reading");
  const readingChip = readingChipShown ? (
    <div
      data-ltm-reading-chip
      data-ltm-reading={reading ? "live" : "preview"}
      className="mari-editor-panel mari-editor-panel--soft flex min-h-11 min-w-0 max-w-full shrink-0 items-center gap-2 pr-3 text-xs text-[var(--marinara-editor-muted)]"
    >
      <SetupSprite
        sprite="archive-working-mini"
        frame={reading ? undefined : 0}
        packageVersion={props.package?.version}
      />
      <span className="min-w-0 truncate">{localizeUi("ui.longTermMemory.longtermmemorydetail.readingLastReply")}</span>
    </div>
  ) : null;

  const headerExtras = (
    <>
      {noChatChip}
      <div ref={addMenuRef} className="relative">
        <Button
          ref={addTriggerRef}
          primary
          className="min-h-11 min-w-11"
          onClick={() => setAddOpen((value) => !value)}
          aria-expanded={addOpen}
          aria-controls={addOpen ? "ltm-add-menu" : undefined}
          aria-label={addMemoriesLabel}
          title={addMemoriesLabel}
        >
          <Plus aria-hidden="true" size="0.75rem" />
          {/* In the Engine header the panel container query cannot reach the label; use the viewport instead. */}
          <span data-ltm-add-label className={props.engineHeader ? "hidden md:inline" : "hidden"}>
            {addMemoriesLabel}
          </span>
        </Button>
        {addOpen ? (
          <HeaderMenu
            anchorRef={addMenuRef}
            id="ltm-add-menu"
            role="group"
            aria-labelledby="ltm-add-menu-title"
            aria-describedby="ltm-add-menu-description"
          >
            <div className="px-2 py-1">
              <h2 id="ltm-add-menu-title" className="text-sm font-semibold">
                {localizeUi("ui.longTermMemory.longtermmemorydetail.addMemories")}
              </h2>
              <p id="ltm-add-menu-description" className="mt-0.5 text-xs text-[var(--muted-foreground)]">
                {localizeUi("ui.longTermMemory.longtermmemorydetail.durableContextUsuallyStartsInAnExistingSource")}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void openSources()}
              className="mari-editor-tab mt-1 flex min-h-16 w-full items-center gap-3 rounded-md p-3 text-left"
            >
              <Upload aria-hidden="true" size="1rem" className="shrink-0 text-[var(--marinara-editor-accent)]" />
              <span>
                <strong className="block text-sm">
                  {localizeUi("ui.longTermMemory.longtermmemorydetail.importSources")}
                </strong>
                <span className="block text-xs text-[var(--marinara-editor-accent)]">
                  {localizeUi("ui.longTermMemory.longtermmemorydetail.recommended")}
                </span>
                <span className="block text-xs text-[var(--muted-foreground)]">
                  {localizeUi("ui.longTermMemory.longtermmemorydetail.charactersLorebooksAndChatSummaries")}
                </span>
              </span>
            </button>
            <div className="my-1 border-t border-[var(--border)]" />
            <button
              type="button"
              onClick={() => {
                setAddOpen(false);
                // The Vault owns the editor; from another tab the request waits for the Vault to open.
                void selectDestination("vault").then((opened) => {
                  if (opened) setCreateMemoryRequest(Date.now());
                });
              }}
              className="mari-editor-tab flex min-h-14 w-full items-center gap-3 rounded-md p-3 text-left"
            >
              <Pencil aria-hidden="true" size="1rem" className="shrink-0" />
              <span>
                <strong className="block text-sm">
                  {localizeUi("ui.longTermMemory.longtermmemorydetail.createManually")}
                </strong>
                <span className="block text-xs text-[var(--muted-foreground)]">
                  {localizeUi("ui.longTermMemory.longtermmemorydetail.oneOffDurableContext")}
                </span>
              </span>
            </button>
          </HeaderMenu>
        ) : null}
      </div>
      <div ref={helpMenuRef} className="relative">
        <IconButton
          icon={CircleHelp}
          label={localizeUi("ui.longTermMemory.tour.help")}
          onClick={() => setHelpOpen((value) => !value)}
          aria-expanded={helpOpen}
          aria-controls={helpOpen ? "ltm-help-menu" : undefined}
          className="h-11 min-h-11 w-11 min-w-11"
          data-ltm-onboarding-help
        />
        {helpOpen ? (
          <HeaderMenu
            anchorRef={helpMenuRef}
            id="ltm-help-menu"
            role="group"
            aria-label={localizeUi("ui.longTermMemory.tour.help")}
            data-ltm-help-menu
          >
            <button
              type="button"
              data-ltm-help-tour
              onClick={() => void startTour()}
              className="mari-editor-tab flex min-h-14 w-full items-center gap-3 rounded-md p-3 text-left"
            >
              <MapIcon aria-hidden="true" size="1rem" className="shrink-0 text-[var(--marinara-editor-accent)]" />
              <span>
                <strong className="block text-sm">{localizeUi("ui.longTermMemory.tour.takeTour")}</strong>
                <span className="block text-xs text-[var(--muted-foreground)]">
                  {localizeUi("ui.longTermMemory.tour.takeTourHint", { count: LTM_TOUR_STOPS.length })}
                </span>
              </span>
            </button>
            <button
              type="button"
              data-ltm-help-setup
              onClick={runSetup}
              className="mari-editor-tab mt-1 flex min-h-14 w-full items-center gap-3 rounded-md p-3 text-left"
            >
              <RotateCcw aria-hidden="true" size="1rem" className="shrink-0" />
              <span>
                <strong className="block text-sm">{localizeUi("ui.longTermMemory.tour.runSetupAgain")}</strong>
                <span className="block text-xs text-[var(--muted-foreground)]">
                  {localizeUi("ui.longTermMemory.tour.runSetupAgainHint")}
                </span>
              </span>
            </button>
            <button
              type="button"
              data-ltm-help-whats-new
              onClick={() => {
                setHelpOpen(false);
                setWhatsNewOpen(true);
              }}
              className="mari-editor-tab mt-1 flex min-h-14 w-full items-center gap-3 rounded-md p-3 text-left"
            >
              <Sparkles aria-hidden="true" size="1rem" className="shrink-0" />
              <span>
                <strong className="block text-sm">{localizeUi("ui.longTermMemory.whatsnew.helpTitle")}</strong>
                <span className="block text-xs text-[var(--muted-foreground)]">
                  {localizeUi("ui.longTermMemory.whatsnew.helpHint")}
                </span>
              </span>
            </button>
          </HeaderMenu>
        ) : null}
      </div>
    </>
  );

  return (
    <main
      data-ltm-surface="detail"
      aria-labelledby={props.engineHeader ? undefined : "ltm-detail-title"}
      className="mari-editor-shell mari-editor-legacy-bridge flex min-h-0 flex-1 flex-col overflow-hidden"
      style={{ containerName: "ltm-detail", containerType: "inline-size" }}
    >
      <style>{`
        [data-ltm-surface="detail"] [data-ltm-navigation="desktop"] {
          display: flex;
        }
        [data-ltm-surface="detail"] [data-ltm-navigation="mobile"] {
          display: none;
        }
        [data-ltm-mobile-navigation] {
          display: none;
        }
        [data-ltm-surface="detail"] [data-ltm-navigation="desktop"] .mari-editor-tab {
          height: auto;
          min-height: 2.75rem;
        }
        [data-ltm-surface="detail"] [data-ltm-detail-content] {
          padding: 1.5rem;
        }
        @container ltm-detail (max-width: 47.99rem) {
          [data-ltm-surface="detail"] [data-ltm-detail-icon] {
            width: 0.875rem;
            height: 0.875rem;
          }
          [data-ltm-surface="detail"] [data-ltm-detail-content] {
            padding: 1rem;
          }
          [data-ltm-surface="detail"] [data-ltm-navigation="desktop"] {
            display: none;
          }
          [data-ltm-surface="detail"] [data-ltm-navigation="mobile"] {
            display: grid;
          }
          [data-ltm-mobile-navigation] {
            display: block;
          }
        }
        /* The count is a pill in the accent colour so a waiting number reads at a glance. */
        [data-ltm-surface="detail"] [data-ltm-navigation="desktop"] [data-ltm-badge] {
          border-color: transparent;
          background: color-mix(in srgb, var(--marinara-editor-accent) 22%, transparent);
          color: var(--marinara-editor-text);
          font-weight: 600;
        }
        [data-ltm-navigation="mobile"] > [data-ltm-control="navigation"] {
          min-height: 2.75rem;
          min-width: 0;
          width: 100%;
        }
        [data-ltm-navigation="mobile"] {
          grid-template-columns: repeat(5, minmax(0, 1fr));
        }
        /* The count sits on the icon's top-right corner, leaving most of the icon visible. A count too wide for the
           space beside the icon slides left, over the icon, only as far as it must to stay 0.125rem inside its tab.
           cqw is the tab's content width (its 0.25rem side padding, set here, left out), 100% the count's own width. */
        [data-ltm-navigation="mobile"] [data-ltm-control="navigation"] {
          container-type: inline-size;
          padding-inline: 0.25rem;
        }
        [data-ltm-navigation="mobile"] [data-ltm-badge] {
          position: absolute;
          left: calc(50% + 0.25rem);
          top: 0.25rem;
          margin-left: 0;
          translate: min(0px, calc(50cqw - 0.125rem - 100%));
        }
        [data-ltm-destination-content] > section {
          scroll-margin-top: 1rem;
        }
        [data-ltm-tab-focus]:focus-visible {
          outline: 2px solid var(--marinara-editor-focus-ring);
        }
        [data-ltm-surface="detail"] {
          /* Measured on the status panel in the default Engine themes: at least 10.0:1 light, 9.1:1 dark (WCAG 2.x, 2026-10-25). */
          --ltm-success: color-mix(in oklab, var(--marinara-editor-accent) 40%, var(--marinara-editor-text));
        }
        [data-ltm-accent-border],
        [data-ltm-status="success"]:not(.mari-editor-panel),
        [data-ltm-freshness="fresh"] {
          border-color: color-mix(in srgb, var(--marinara-editor-accent) 30%, transparent);
        }
        /* Panel width decides these, so a narrow panel on a wide window keeps the compact header. */
        @container ltm-detail (min-width: 40rem) {
          [data-ltm-health-detail] {
            display: inline;
          }
        }
        @container ltm-detail (min-width: 48rem) {
          [data-ltm-add-label],
          [data-ltm-no-chat-label] {
            display: inline;
          }
          [data-ltm-surface="vault-health-pill"] {
            display: flex;
          }
        }
        @container ltm-detail (max-width: 47.99rem) {
          [data-ltm-surface="detail"] > .mari-editor-header {
            flex-wrap: nowrap;
            gap: 0.375rem;
            padding-inline: 0.625rem;
          }
          [data-ltm-surface="detail"] > .mari-editor-header > .mari-editor-header-main {
            flex-basis: auto;
            gap: 0.5rem;
          }
          [data-ltm-surface="detail"] > .mari-editor-header > .mari-editor-actions {
            width: auto;
            gap: 0.25rem;
            border-top: 0;
            padding-top: 0;
          }
        }
        @container ltm-detail (max-width: 22.49rem) {
          [data-ltm-surface="detail"] > .mari-editor-header {
            gap: 0.25rem;
            padding-inline: 0.5rem;
          }
          [data-ltm-surface="detail"] > .mari-editor-header > .mari-editor-header-main {
            gap: 0.375rem;
          }
          [data-ltm-surface="detail"] > .mari-editor-header .mari-editor-icon-tile {
            display: none;
          }
        }
      `}</style>
      {navigationPrompt ? (
        <UnsavedChangesDialog
          description={localizeUi("ui.longTermMemory.longtermmemorydetail.unsavedNavigationDescription", {
            action: navigationPrompt,
          })}
          stayLabel={localizeUi("ui.longTermMemory.memoryvault.stay")}
          busy={navigationSaveInFlight}
          saveFailedText={
            navigationSaveFailed ? localizeUi("ui.longTermMemory.longtermmemorydetail.saveBeforeLeavingFailed") : null
          }
          onDecision={(decision) => void finishNavigationPrompt(decision)}
        />
      ) : null}
      {/* Capability API 1.390: the Engine draws the header; put our extra buttons in its slot. */}
      {props.engineHeader ? (
        props.headerSlot ? (
          createPortal(headerExtras, props.headerSlot)
        ) : null
      ) : (
        <header className="mari-editor-header relative z-20">
          <div className="mari-editor-header-main">
            <IconButton
              icon={ArrowLeft}
              iconSize="1.125rem"
              label={backToAgentsLabel}
              data-ltm-control="back"
              onClick={() => void close()}
            />
            <span className="mari-editor-icon-tile">
              <Sparkles aria-hidden="true" size="1.125rem" data-ltm-detail-icon />
            </span>
            <div className="min-w-0 flex-1">
              <h1 id="ltm-detail-title" className="mari-editor-title truncate">
                {props.agent?.name?.trim() || localizeUi("ui.longTermMemory.longtermmemorydetail.longTermMemory")}
              </h1>
              <p className="mari-editor-meta mt-0.5">
                {props.agent?.author?.trim() || "Pasta Devs"}
                {props.package?.version ? ` · v${props.package.version}` : ""}
              </p>
            </div>
          </div>
          <div className="mari-editor-actions flex">
            {headerExtras}
            {props.onManagePackage ? (
              <IconButton
                icon={Settings2}
                label={localizeUi("ui.longTermMemory.longtermmemorydetail.managePackage")}
                data-ltm-control="manage-package"
                onClick={props.onManagePackage}
                className="h-11 min-h-11 w-11 min-w-11"
              />
            ) : null}
          </div>
        </header>
      )}
      <div className="mari-editor-content" data-ltm-detail-content>
        <div
          className="mari-editor-content-inner mari-editor-content-inner--wide space-y-5"
          style={{ maxWidth: "90rem" }}
        >
          <div className="flex min-h-0 min-w-0 gap-5">
            <div className="min-w-0 flex-1 space-y-3">
              <div className="flex min-w-0 flex-wrap items-stretch gap-3">
                <LongTermMemoryNavigation
                  destination={destination}
                  onDestinationChange={selectDestination}
                  badges={{
                    memories: savedMemoryCount,
                    review: pendingDrafts.data?.mutations ?? pendingDrafts.data?.count,
                  }}
                />
                {readingChip}
                {health !== "healthy" && !emptyUnbuiltVault && !needsHealthAttention && !status.isError ? (
                  <div
                    aria-busy={status.isFetching}
                    data-ltm-surface="vault-health-pill"
                    className="mari-editor-panel mari-editor-panel--soft hidden min-h-11 shrink-0 items-center gap-2 px-3 text-xs text-[var(--marinara-editor-muted)]"
                  >
                    <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${healthTone}`} />
                    <span aria-live="polite" aria-atomic="true">
                      {status.data ? healthLabel : localizeUi("ui.longTermMemory.longtermmemorydetail.loadingStatus")}
                    </span>
                    {needsHealthAttention ? null : (
                      <InfoPopover
                        label={localizeUi("ui.longTermMemory.longtermmemorydetail.howToRepairVaultHealth")}
                        content={healthInfo}
                        compact
                      />
                    )}
                  </div>
                ) : null}
              </div>
              {needsHealthAttention ? (
                <StatusSurface
                  tone={healthNeedsDangerTone ? "danger" : "warning"}
                  data-ltm-surface="vault-health-warning"
                  className="min-h-9 justify-between px-3 py-1 text-sm font-medium"
                >
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    {healthNeedsDangerTone ? (
                      <TriangleAlert aria-hidden="true" size="1rem" className="shrink-0" />
                    ) : null}
                    <span className="font-semibold">{healthLabel}</span>
                    <span data-ltm-health-detail className="hidden truncate">
                      {localizeUi("ui.longTermMemory.longtermmemorydetail.recallMayMissMemories")}
                    </span>
                  </span>
                  {repairButton()}
                </StatusSurface>
              ) : null}
              {embeddingsNeedAttention && !needsHealthAttention ? (
                <StatusSurface
                  tone="warning"
                  data-ltm-surface="semantic-recall-warning"
                  className="min-h-9 justify-between px-3 py-1 text-sm font-medium"
                >
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    <span className="font-semibold">
                      {localizeUi("ui.longTermMemory.longtermmemorydetail.savedButNotSearchable")}
                    </span>
                  </span>
                  {repairButton()}
                </StatusSurface>
              ) : null}
              {repairStatus}
              <div
                data-ltm-destination-content
                role="region"
                aria-label={destinationLabel(destination)}
                className="min-w-0 space-y-5"
                style={{
                  containerName: "ltm-destination",
                  containerType: "inline-size",
                }}
              >
                {status.isError ? (
                  <StatusSurface tone="danger" data-ltm-status-error className="justify-between">
                    {localizeUi("ui.longTermMemory.longtermmemorydetail.longTermMemoryStatusCouldNotLoad")}
                    <Button onClick={() => void status.refetch()}>
                      {status.isFetching ? <Spinner size="0.75rem" /> : <RefreshCw aria-hidden="true" size="0.75rem" />}
                      {localizeUi("ui.longTermMemory.activityview.retry")}
                    </Button>
                  </StatusSurface>
                ) : null}
                {setupOpen ? (
                  <Onboarding
                    props={props}
                    ready={status.isSuccess}
                    savedMemoryCount={savedMemoryCount}
                    pendingDraftCount={pendingDrafts.data?.count}
                    chatLabel={chatLabel}
                    connectedChat={connectedChat}
                    activeChat={activeChat}
                    activationPending={activationPending}
                    onActivate={enableForOnboarding}
                    onOpenReview={openReview}
                    onOpenVault={() => selectDestination("vault")}
                    onStartTour={
                      tourDone
                        ? undefined
                        : () => {
                            setSetupOpen(false);
                            setSetupProgress(readSetupProgress());
                            void startTour();
                          }
                    }
                    onClose={() => {
                      setSetupOpen(false);
                      setSetupProgress(readSetupProgress());
                      // The stage returns focus to its opener first; when that is gone (the empty Vault's button
                      // leaves once setup is done), the help button that reopens setup takes it.
                      requestAnimationFrame(() =>
                        requestAnimationFrame(() => {
                          const active = document.activeElement;
                          if (!active || active === document.body) focusHelpButton();
                        }),
                      );
                    }}
                  />
                ) : null}
                {whatsNewOpen ? (
                  <WhatsNew
                    packageVersion={props.package?.version}
                    onClose={closeWhatsNew}
                    onTour={() => {
                      setWhatsNewOpen(false);
                      void startTour();
                    }}
                    onAction={(action) => {
                      setWhatsNewOpen(false);
                      if (action === "review") void openReview();
                      else void openSources();
                    }}
                  />
                ) : null}
                {tourOpen ? (
                  <Tour
                    hostProps={props}
                    activeChat={activeChat}
                    packageVersion={props.package?.version}
                    onShow={selectDestination}
                    onStop={setTourStopId}
                    onEnd={() => {
                      setTourOpen(false);
                      setTourDone(true);
                      requestAnimationFrame(focusHelpButton);
                    }}
                  />
                ) : null}
                <Destination
                  props={props}
                  onDirtyChange={setDestinationDirty}
                  onSaveRequest={(save) => {
                    destinationSaveRef.current = save;
                  }}
                  onOpenMemory={openMemory}
                  onOpenSources={openSources}
                  onOpenVault={() => void selectDestination("vault")}
                  onOpenReview={openReview}
                  pendingDraftCount={pendingDrafts.data?.drafts ?? pendingDrafts.data?.count}
                  pendingDraftCountedAt={pendingDrafts.dataUpdatedAt}
                  onOpenExtractionSettings={() => void openExtractionSettings()}
                  onOpenSetup={setupProgress === "done" ? undefined : () => setSetupOpen(true)}
                  onRunSetup={runSetup}
                  onStartTour={() => void startTour()}
                  exampleGraph={tourOpen && tourStopId === "linked"}
                  onOpenActivity={
                    destination === "vault" ? (memoryId: string) => void openActivity(memoryId) : undefined
                  }
                  openActivityMemoryId={openActivityMemoryId}
                  onOpenActivityMemoryIdHandled={() => setOpenActivityMemoryId(null)}
                  openActivityOperationId={openActivityOperationId}
                  onOpenActivityOperationIdHandled={() => setOpenActivityOperationId(null)}
                  onOpenRecallSettings={destination === "activity" ? () => void openRecallSettings() : undefined}
                  openForConnection={openForConnection}
                  onOpenForConnectionHandled={() => setOpenForConnection(false)}
                  onRecoverCandidate={recoverCandidate}
                  openedNoteId={openedNoteId}
                  createMemoryRequest={createMemoryRequest}
                  onCreateMemoryRequestHandled={() => setCreateMemoryRequest(null)}
                  reviewSourceNoteId={reviewSourceNoteId}
                  recoveryHandoff={recoveryHandoff}
                  requestedSource={requestedSource}
                  onRequestedSourceHandled={() => setRequestedSource(null)}
                  selectedSource={selectedSource}
                  onSourceChange={setSelectedSource}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
      <div
        data-ltm-mobile-navigation
        className="sticky bottom-0 z-20 border-t border-[var(--marinara-editor-divider)] bg-[var(--marinara-editor-bg)]"
        style={{ paddingBottom: "var(--mari-safe-area-inset-bottom, env(safe-area-inset-bottom))" }}
      >
        <LongTermMemoryNavigation
          mobile
          destination={destination}
          onDestinationChange={selectDestination}
          badges={{
            memories: savedMemoryCount,
            review: pendingDrafts.data?.mutations ?? pendingDrafts.data?.count,
          }}
        />
      </div>
    </main>
  );
}
