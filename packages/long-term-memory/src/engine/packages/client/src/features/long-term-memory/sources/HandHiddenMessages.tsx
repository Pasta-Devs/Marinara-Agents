import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { LtmHandHiddenRunsResponse } from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import {
  errorMessage,
  handHiddenMessagesPath,
  invalidateLtmQueries,
  queryKeys,
  request,
  unhideHandHiddenMessages,
} from "../api";
import { selectLtmPluralForm, useLtmTranslation } from "../localization";
import { Button, ModalDialog, StatusSurface, lockedActionProps } from "../shared-controls";
import { sourceCheckboxClass } from "./source-shared";

type Run = LtmHandHiddenRunsResponse["runs"][number];

// A button that held focus can leave (the opener after the last run is unhidden, Try again after a good read), and
// focus would fall to the page. ModalDialog gives focus back to an opener that is still there on its own.
function restoreFocus(opener: RefObject<HTMLElement | null>, fallback: RefObject<HTMLElement | null>) {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (!active || active === document.body) (opener.current ?? fallback.current)?.focus();
    }),
  );
}

/**
 * Chat Messages, for one chat: a button that opens the messages the user hid from the AI by hand, one line for each
 * unbroken run, each with its own Unhide from AI and a tick for Unhide selected. Shown only while the chat has any.
 * The server lists the runs and writes nothing; the unhide is the Engine's own, so the messages stay the user's choice.
 */
export function HandHiddenMessages({
  chatId,
  locked,
  fallbackFocusRef,
}: {
  chatId: string;
  locked: boolean;
  /** Takes focus when the control that had it is gone: the nearest one that stays. */
  fallbackFocusRef: RefObject<HTMLElement | null>;
}) {
  const { t: localizeUi } = useLtmTranslation();
  const [open, setOpen] = useState(false);
  const runs = useQuery({
    queryKey: queryKeys.handHiddenMessages(chatId),
    queryFn: () => request<LtmHandHiddenRunsResponse>(handHiddenMessagesPath(chatId)),
  });
  const openerRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open) wasOpen.current = true;
    else if (wasOpen.current) {
      wasOpen.current = false;
      restoreFocus(openerRef, fallbackFocusRef);
    }
  }, [open, fallbackFocusRef]);
  const retry = async () => {
    if (runs.isFetching) return;
    if ((await runs.refetch()).data) restoreFocus(openerRef, fallbackFocusRef);
  };
  // No list was ever read. Counted rather than read from isError, which a retry clears while it runs: the button
  // would leave with the focus on it.
  const loadFailed = !runs.data && runs.errorUpdateCount > 0;
  const count = (runs.data?.runs ?? []).reduce((total, run) => total + run.messageIds.length, 0);
  return (
    <>
      {loadFailed ? (
        <StatusSurface tone="danger" className="flex-wrap justify-between" data-ltm-hand-hidden-load-error>
          <span>
            {errorMessage(runs.error, localizeUi("ui.longTermMemory.sourcesworkspace.handHiddenCouldNotLoad"))}
          </span>
          <Button {...lockedActionProps(runs.isFetching)} onClick={() => void retry()}>
            {localizeUi("errors.tryAgain")}
          </Button>
        </StatusSurface>
      ) : null}
      {count ? (
        <Button
          ref={openerRef}
          className="mari-editor-action--compact self-start"
          onClick={() => {
            setOpen(true);
            // The list may have changed since it was read (messages hidden or shown in the chat meanwhile).
            void runs.refetch();
          }}
          data-ltm-hand-hidden-open
        >
          {localizeUi("ui.longTermMemory.sourcesworkspace.handHiddenButton", { count })}
        </Button>
      ) : null}
      {open ? (
        <HandHiddenDialog chatId={chatId} runs={runs.data?.runs ?? []} locked={locked} close={() => setOpen(false)} />
      ) : null}
    </>
  );
}

const runKey = (run: Run) => run.messageIds[0]!;

function HandHiddenDialog({
  chatId,
  runs,
  locked: sourceTaskRunning,
  close,
}: {
  chatId: string;
  runs: Run[];
  locked: boolean;
  close: () => void;
}) {
  const { t: localizeUi, locale } = useLtmTranslation();
  const queryClient = useQueryClient();
  const id = useId();
  const selectAllRef = useRef<HTMLInputElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  // A run that was unhidden (or changed) drops out of the list, so its tick goes with it.
  const selected = runs.filter((run) => ticked.has(runKey(run)));
  const allSelected = runs.length > 0 && selected.length === runs.length;
  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = selected.length > 0 && !allSelected;
  }, [selected.length, allSelected]);

  const unhide = async (chosen: Run[]) => {
    if (busy || sourceTaskRunning || !chosen.length) return;
    const ids = chosen.flatMap((run) => run.messageIds);
    setBusy(true);
    setError("");
    setResult("");
    const { updated, error: failure } = await unhideHandHiddenMessages(chatId, ids);
    if (failure)
      setError(errorMessage(failure, localizeUi("ui.longTermMemory.longtermmemorydetail.couldNotUpdateThisChat")));
    // A later chunk failing leaves the earlier ones done: say both.
    if (!failure || updated) {
      const partial =
        !failure && updated < ids.length
          ? ` ${localizeUi("ui.longTermMemory.sourcesworkspace.handHiddenPartial")}`
          : "";
      setResult(
        localizeUi(
          selectLtmPluralForm(locale, ids.length) === "one"
            ? "ui.longTermMemory.sourcesworkspace.handHiddenResultOne"
            : "ui.longTermMemory.sourcesworkspace.handHiddenResultOther",
          { count: updated, total: ids.length },
        ) + partial,
      );
    }
    // Whenever a request went through, also if it changed nothing (the messages may have been shown meanwhile): this
    // list, the Sources rows (which show these messages as their own pieces), the branch tail notice and the Engine's
    // message list for the chat, so its eye icons follow.
    if (!failure || updated) {
      await invalidateLtmQueries(queryClient, [
        queryKeys.handHiddenMessages(chatId),
        queryKeys.preview,
        queryKeys.branchHiddenTail(chatId),
        ["chats", "messages", chatId],
      ]).catch(() => undefined);
    }
    // Only the runs that were sent lose their tick.
    setTicked((current) => new Set([...current].filter((key) => !chosen.some((run) => runKey(run) === key))));
    setBusy(false);
    // The button that was pressed may be gone with its run: keep focus inside the dialog.
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (!active || active === document.body || !active.isConnected) closeRef.current?.focus();
    });
  };

  const locked = lockedActionProps(busy || sourceTaskRunning);
  // The unhide goes out in chunks. The dialog stays until the last one is sent, so no import can start in between.
  const closeWhenIdle = () => {
    if (!busy) close();
  };
  const runLabel = (run: Run) =>
    run.first === run.last
      ? localizeUi("ui.longTermMemory.sourcesworkspace.handHiddenRunOne", { first: run.first })
      : localizeUi("ui.longTermMemory.sourcesworkspace.handHiddenRunRange", { first: run.first, last: run.last });
  return (
    <ModalDialog
      titleId={`${id}-title`}
      descriptionId={`${id}-description`}
      initialFocus="[data-ltm-hand-hidden-close]"
      onCancel={closeWhenIdle}
      panelClassName="max-w-md"
      data-ltm-hand-hidden-dialog
    >
      <h2 id={`${id}-title`} className="text-base font-semibold">
        {localizeUi("ui.longTermMemory.sourcesworkspace.handHiddenTitle")}
      </h2>
      <p id={`${id}-description`} className="text-sm text-[var(--muted-foreground)]">
        {localizeUi("ui.longTermMemory.sourcesworkspace.handHiddenDescription")}
      </p>
      {runs.length ? (
        <>
          <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
            <input
              ref={selectAllRef}
              type="checkbox"
              className={sourceCheckboxClass}
              checked={allSelected}
              aria-disabled={busy || undefined}
              onChange={(event) => {
                if (!busy) setTicked(event.currentTarget.checked ? new Set(runs.map(runKey)) : new Set());
              }}
              data-ltm-hand-hidden-select-all
            />
            <span>{localizeUi("ui.longTermMemory.sourceoperation.selectAll")}</span>
          </label>
          <ul aria-busy={busy} className="max-h-72 divide-y divide-[var(--border)] overflow-y-auto">
            {runs.map((run) => (
              <li
                key={runKey(run)}
                className="flex min-h-11 items-center justify-between gap-2"
                data-ltm-hand-hidden-run
              >
                <label className="flex min-h-11 flex-1 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className={sourceCheckboxClass}
                    checked={ticked.has(runKey(run))}
                    aria-disabled={busy || undefined}
                    onChange={(event) => {
                      if (busy) return;
                      const checked = event.currentTarget.checked;
                      setTicked((current) => {
                        const next = new Set(current);
                        if (checked) next.add(runKey(run));
                        else next.delete(runKey(run));
                        return next;
                      });
                    }}
                  />
                  <span>{runLabel(run)}</span>
                </label>
                <Button
                  {...locked}
                  aria-label={`${localizeUi("ui.longTermMemory.sourcesworkspace.handHiddenUnhide")}: ${runLabel(run)}`}
                  onClick={() => void unhide([run])}
                  data-ltm-hand-hidden-unhide
                >
                  {localizeUi("ui.longTermMemory.sourcesworkspace.handHiddenUnhide")}
                </Button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="text-sm text-[var(--muted-foreground)]" data-ltm-hand-hidden-empty>
          {localizeUi("ui.longTermMemory.sourcesworkspace.handHiddenNone")}
        </p>
      )}
      <p role="status" className="text-xs text-[var(--muted-foreground)]" data-ltm-hand-hidden-result>
        {result}
      </p>
      {error ? (
        <p role="alert" className="text-xs text-[var(--destructive)]" data-ltm-hand-hidden-error>
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button ref={closeRef} {...lockedActionProps(busy)} onClick={closeWhenIdle} data-ltm-hand-hidden-close>
          {localizeUi("ui.longTermMemory.memoryvault.close")}
        </Button>
        {runs.length ? (
          <Button
            primary
            {...lockedActionProps(busy || sourceTaskRunning || selected.length === 0)}
            onClick={() => void unhide(selected)}
            data-ltm-hand-hidden-unhide-selected
          >
            {localizeUi("ui.longTermMemory.sourcesworkspace.handHiddenUnhideSelected", {
              count: selected.reduce((total, run) => total + run.messageIds.length, 0),
            })}
          </Button>
        ) : null}
      </div>
    </ModalDialog>
  );
}
