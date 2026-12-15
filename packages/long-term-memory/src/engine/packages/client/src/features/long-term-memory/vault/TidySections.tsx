import { useEffect, useId, useRef, useState } from "react";
import type {
  LtmSectionTidyApplyResponse,
  LtmSectionTidyPreviewResponse,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { errorMessage, request } from "../api";
import { useLtmTranslation } from "../localization";
import { Button, ModalDialog, Spinner, StatusSurface, lockedActionProps } from "../shared-controls";

type Phase = "confirm" | "checking" | "results" | "empty" | "error";

/** Stored sections join pieces with blank lines and the model with one, so spacing alone is no change. */
const flat = (text: string | undefined) => text?.replace(/\s+/g, " ").trim();

/**
 * "Tidy sections" for one character memory, in the steps of Tidy with AI: Start sends the memory to the extraction
 * model, the rewrite shows beside the current text with the contradictions it found, and only Apply writes it. Apply
 * sends the preview's revision, so a memory changed since the preview is refused and previewed again.
 */
export function TidySectionsDialog({
  noteId,
  sectionLabel,
  onClose,
  onApplied,
}: {
  noteId: string;
  sectionLabel: (key: string) => string;
  onClose: () => void;
  /** Runs after Apply wrote the rewrite, before the dialog closes. */
  onApplied: (response: LtmSectionTidyApplyResponse) => Promise<void> | void;
}) {
  const { t: localizeUi } = useLtmTranslation();
  const titleId = useId();
  const descriptionId = useId();
  const [phase, setPhase] = useState<Phase>("confirm");
  const [preview, setPreview] = useState<LtmSectionTidyPreviewResponse | null>(null);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const controller = useRef<AbortController | null>(null);

  // Closing while the model reads drops the request.
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    root.current?.querySelector<HTMLElement>("[data-ltm-tidy-focus]")?.focus({ preventScroll: true });
  }, [phase]);

  const start = async () => {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setMessage("");
    setPhase("checking");
    try {
      const response = await request<LtmSectionTidyPreviewResponse>(
        "/tidy-sections/preview",
        "POST",
        { noteId },
        current.signal,
      );
      if (current.signal.aborted) return;
      setPreview(response);
      const unchanged =
        !response.contradictions.length &&
        Object.keys(response.before).length === Object.keys(response.after).length &&
        Object.entries(response.after).every(([key, text]) => flat(response.before[key]) === flat(text));
      setPhase(unchanged ? "empty" : "results");
    } catch (error) {
      if (current.signal.aborted) return;
      setMessage(errorMessage(error, localizeUi("ui.longTermMemory.tidySections.failed")));
      setPhase("error");
    }
  };
  const cancel = () => {
    controller.current?.abort();
    setPhase("confirm");
  };
  const apply = async () => {
    if (saving || !preview) return;
    setSaving(true);
    setMessage("");
    try {
      const response = await request<LtmSectionTidyApplyResponse>("/tidy-sections/apply", "POST", {
        noteId,
        revision: preview.revision,
        sections: preview.after,
      });
      await onApplied(response);
      onClose();
    } catch (error) {
      // A refused apply (the memory changed) needs a new preview, so it shows with Try again.
      setMessage(errorMessage(error, localizeUi("ui.longTermMemory.tidySections.failed")));
      setPhase("error");
    } finally {
      setSaving(false);
    }
  };

  const lock = lockedActionProps(saving);
  // Back waits for a running apply, so the dialog never closes on a write still in progress.
  const close = () => {
    if (!saving) onClose();
  };
  const back = (focus = false) => (
    <Button data-ltm-tidy-back data-ltm-tidy-focus={focus || undefined} onClick={close} {...lock}>
      {localizeUi("ui.longTermMemory.longtermmemorydetail.back")}
    </Button>
  );
  const keys = preview ? [...new Set([...Object.keys(preview.before), ...Object.keys(preview.after)])] : [];

  return (
    <ModalDialog
      titleId={titleId}
      descriptionId={descriptionId}
      initialFocus="[data-ltm-tidy-focus]"
      onCancel={close}
      panelClassName="max-w-lg max-h-full overflow-y-auto"
      data-ltm-tidy-sections-dialog
    >
      <h2 id={titleId} className="text-base font-semibold text-[var(--foreground)]">
        {localizeUi("ui.longTermMemory.tidySections.title")}
      </h2>
      <p id={descriptionId} className="text-sm text-[var(--muted-foreground)]">
        {localizeUi("ui.longTermMemory.tidySections.text")}
      </p>
      <div ref={root} data-ltm-tidy-sections-state={phase} className="space-y-3">
        {phase === "confirm" ? (
          <>
            <p className="text-xs text-[var(--muted-foreground)]">
              {localizeUi("ui.longTermMemory.tidySections.manualNote")}
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              {back()}
              <Button primary data-ltm-tidy-start data-ltm-tidy-focus onClick={() => void start()}>
                {localizeUi("ui.longTermMemory.tidy.start")}
              </Button>
            </div>
          </>
        ) : null}
        {phase === "checking" ? (
          <>
            <StatusSurface busy>{localizeUi("ui.longTermMemory.tidySections.checking")}</StatusSurface>
            <div className="flex justify-end">
              <Button data-ltm-tidy-cancel data-ltm-tidy-focus onClick={cancel}>
                {localizeUi("ui.longTermMemory.memoryvault.cancel")}
              </Button>
            </div>
          </>
        ) : null}
        {phase === "results" && preview ? (
          <>
            {preview.contradictions.length ? (
              <section data-ltm-tidy-contradictions className="space-y-1">
                <h3 className="text-xs font-semibold text-[var(--marinara-editor-accent)]">
                  {localizeUi("ui.longTermMemory.tidySections.contradictions")}
                </h3>
                <p className="text-xs text-[var(--muted-foreground)]">
                  {localizeUi("ui.longTermMemory.tidySections.contradictionsHint")}
                </p>
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {preview.contradictions.map((contradiction, index) => (
                    <li key={index} data-ltm-tidy-contradiction className="break-words">
                      {contradiction.sectionKey ? `${sectionLabel(contradiction.sectionKey)}: ` : ""}
                      {contradiction.statements.join(" / ")}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            <ul data-ltm-tidy-list className="space-y-3 overflow-y-auto" style={{ maxHeight: "min(24rem, 50vh)" }}>
              {keys.map((key) => {
                const before = preview.before[key];
                const after = preview.after[key];
                return (
                  <li
                    key={key}
                    data-ltm-tidy-section={key}
                    className="space-y-2 rounded-md border border-[var(--border)] p-3"
                  >
                    <p className="text-xs font-semibold">{sectionLabel(key)}</p>
                    <div className="space-y-1">
                      <p className="text-xs text-[var(--muted-foreground)]">
                        {localizeUi("ui.longTermMemory.tidySections.before")}
                      </p>
                      <p data-ltm-tidy-before className="whitespace-pre-wrap break-words text-sm">
                        {before ?? localizeUi("ui.longTermMemory.tidySections.added")}
                      </p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs text-[var(--muted-foreground)]">
                        {localizeUi("ui.longTermMemory.tidySections.after")}
                      </p>
                      <p data-ltm-tidy-after className="whitespace-pre-wrap break-words text-sm">
                        {after ?? localizeUi("ui.longTermMemory.tidySections.removed")}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="flex flex-wrap justify-end gap-2">
              {back(true)}
              <Button primary data-ltm-tidy-apply onClick={() => void apply()} {...lock}>
                {saving ? <Spinner /> : null}
                {localizeUi("ui.longTermMemory.memoryvault.apply")}
              </Button>
            </div>
          </>
        ) : null}
        {phase === "empty" ? (
          <>
            <p className="text-sm text-[var(--foreground)]">{localizeUi("ui.longTermMemory.tidySections.empty")}</p>
            <div className="flex justify-end">
              <Button data-ltm-tidy-focus onClick={onClose}>
                {localizeUi("ui.longTermMemory.longtermmemorydetail.back")}
              </Button>
            </div>
          </>
        ) : null}
        {phase === "error" ? (
          <>
            <StatusSurface tone="danger">{message}</StatusSurface>
            <div className="flex flex-wrap justify-end gap-2">
              {back()}
              <Button primary data-ltm-tidy-focus onClick={() => void start()}>
                {localizeUi("errors.tryAgain")}
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </ModalDialog>
  );
}
