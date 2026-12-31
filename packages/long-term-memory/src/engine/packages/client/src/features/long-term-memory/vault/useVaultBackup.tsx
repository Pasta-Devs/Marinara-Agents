import { useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, Upload } from "lucide-react";
import { ActionMenuItem } from "../ActionMenu";
import { downloadBackup, errorMessage, invalidateLtmQueries, queryKeys, request } from "../api";
import { Button, confirm, lockedActionProps } from "../shared-controls";
import { selectLtmPluralForm, useLtmTranslation, type LtmTranslationFunction } from "../localization";
import type { LongTermMemoryDestinationProps } from "../types";

type BackupCounts = { notes: number; drafts: number; rejectedSuggestions: number };
type BackupPreview = { backup: unknown; exportedAt: string; incoming: BackupCounts; current: BackupCounts };

/** Downloads a backup and says so in a toast, with how many damaged memories it had to leave out, if known. */
export async function saveBackup(localizeUi: LtmTranslationFunction, locale: string) {
  try {
    const leftOut = await downloadBackup();
    if (leftOut === null)
      toast.warning(localizeUi("ui.longTermMemory.memorysettings.memoryBackupNotChecked"), { duration: 12_000 });
    else if (!leftOut) toast.success(localizeUi("ui.longTermMemory.memorysettings.memoryBackupExported"));
    else
      toast.warning(
        localizeUi(
          selectLtmPluralForm(locale, leftOut) === "one"
            ? "ui.longTermMemory.memorysettings.memoryBackupLeftOutOne"
            : "ui.longTermMemory.memorysettings.memoryBackupLeftOutOther",
          { count: leftOut },
        ),
        { duration: 12_000 },
      );
  } catch (error) {
    toast.error(errorMessage(error, localizeUi("ui.longTermMemory.memorysettings.couldNotExportMemoryData")));
  }
}

/**
 * Back up and Restore for the Memory Vault header. `items` goes in its "⋯" menu; `panel` goes under it and holds
 * the restore steps (Choose backup, the incoming counts, Replace); each result is a toast. `busy` and `setBusy` are
 * the Vault's own lock, which a running restore holds so no memory is saved or archived into a half-replaced vault;
 * `unsavedTitle` names the open memory when it has unsaved edits, which a restore drops; `onReplaced` runs after a restore replaced the vault, so the Vault can drop what it has open.
 */
export function useVaultBackup({
  props,
  busy: vaultBusy,
  setBusy: setVaultBusy,
  unsavedTitle,
  onReplaced,
}: {
  props: LongTermMemoryDestinationProps["props"];
  busy: boolean;
  setBusy: Dispatch<SetStateAction<string>>;
  unsavedTitle: string | null;
  onReplaced: () => void;
}): { items: ReactNode; panel: ReactNode } {
  const { t: localizeUi, locale } = useLtmTranslation();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState("");
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  // Restore is an item of the header's "⋯" menu, which closes when it is chosen, so focus goes back to the menu's button.
  const focusRestore = () => document.querySelector<HTMLElement>("[data-ltm-vault-more]")?.focus();
  const replaceButton = useRef<HTMLButtonElement>(null);
  const busy = vaultBusy || pending !== "";
  const lock = lockedActionProps(busy);

  const exportBackup = async () => {
    if (busy) return;
    setPending("export");
    try {
      await saveBackup(localizeUi, locale);
    } finally {
      setPending("");
    }
  };

  const previewBackup = async (file: File) => {
    setPending("preview");
    try {
      const backup = JSON.parse(await file.text());
      const checked = await request<Omit<BackupPreview, "backup">>("/backup/preview", "POST", backup);
      setPreview({ ...checked, backup });
      // The Choose backup button is replaced by the counts step, so focus moves to the next action.
      window.requestAnimationFrame(() => replaceButton.current?.focus());
      toast.success(localizeUi("ui.longTermMemory.memoryvault.backupValidatedReviewCounts"));
    } catch (error) {
      setPreview(null);
      toast.error(errorMessage(error, localizeUi("ui.longTermMemory.memoryvault.couldNotValidateBackup")));
    } finally {
      setPending("");
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const importBackup = async () => {
    if (busy || !preview) return;
    if (
      !(await confirm(
        props,
        localizeUi("ui.longTermMemory.memoryvault.replaceLongTermMemoryData"),
        [
          localizeUi(
            selectLtmPluralForm(locale, preview.incoming.notes) === "one"
              ? "ui.longTermMemory.memoryvault.replaceLongTermMemoryDataDescriptionOne"
              : "ui.longTermMemory.memoryvault.replaceLongTermMemoryDataDescriptionOther",
            { count: preview.incoming.notes, date: new Date(preview.exportedAt).toLocaleString(locale) },
          ),
          ...(unsavedTitle === null
            ? []
            : [localizeUi("ui.longTermMemory.memoryvault.replaceDropsUnsavedEdits", { title: unsavedTitle })]),
        ].join("\n\n"),
        localizeUi("ui.longTermMemory.memoryvault.replaceData"),
        true,
      ))
    )
      return;
    setPending("import");
    setVaultBusy("restore");
    try {
      await request("/backup/import", "POST", preview.backup);
      setPreview(null);
      setRestoreOpen(false);
      onReplaced();
      // The panel (and its focused Replace button) is gone; the Vault's own focus move may land on a hidden
      // control, so return focus to Restore after it.
      window.requestAnimationFrame(() => focusRestore());
      // The restore replaces the whole vault and the settings, so everything cached is stale. Memory Settings
      // refills its forms from the refetched settings when it opens.
      await invalidateLtmQueries(queryClient, [queryKeys.root]);
      toast.success(localizeUi("ui.longTermMemory.memoryvault.memoryBackupImported"));
    } catch (error) {
      toast.error(errorMessage(error, localizeUi("ui.longTermMemory.memoryvault.couldNotImportMemoryData")));
    } finally {
      setPending("");
      setVaultBusy((current) => (current === "restore" ? "" : current));
    }
  };

  const closeRestore = () => {
    if (busy) return;
    setRestoreOpen(false);
    setPreview(null);
    focusRestore();
  };

  const items = (
    <>
      <ActionMenuItem
        icon={Download}
        label={localizeUi("ui.longTermMemory.memoryvault.backUp")}
        description={localizeUi("ui.longTermMemory.memoryvault.backUpHint")}
        locked={busy}
        onSelect={() => void exportBackup()}
        data-ltm-vault-backup
      />
      <ActionMenuItem
        icon={Upload}
        label={localizeUi("ui.longTermMemory.memoryvault.restoreABackup")}
        description={localizeUi("ui.longTermMemory.memoryvault.restoreABackupHint")}
        locked={busy}
        onSelect={() => {
          setRestoreOpen(true);
          // The panel opens away from the menu, so the keyboard goes to its first step.
          window.requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>("button")?.focus());
        }}
        data-ltm-vault-restore
      />
    </>
  );

  const panel = (
    <>
      {restoreOpen ? (
        <div
          ref={panelRef}
          role="group"
          aria-label={localizeUi("ui.longTermMemory.memoryvault.restoreABackup")}
          data-ltm-vault-restore-panel
          className="mari-editor-panel mari-editor-panel--soft col-span-2 space-y-2 p-3 text-xs"
        >
          {preview ? (
            <>
              <p className="font-semibold">
                {localizeUi("ui.longTermMemory.memoryvault.validatedBackupReadyToImport")}
              </p>
              <p className="text-[var(--muted-foreground)]">
                {localizeUi("ui.longTermMemory.memoryvault.backupCurrent")} {preview.current.notes}{" "}
                {localizeUi("ui.longTermMemory.memoryvault.backupMemories")} {preview.current.drafts}{" "}
                {localizeUi("ui.longTermMemory.memoryvault.backupDraftsIncoming")} {preview.incoming.notes}{" "}
                {localizeUi("ui.longTermMemory.memoryvault.backupMemories")} {preview.incoming.drafts}{" "}
                {localizeUi("ui.longTermMemory.memoryvault.backupDrafts")} {" | "}
                {preview.current.rejectedSuggestions}{" "}
                {localizeUi("ui.longTermMemory.memoryvault.backupRejectedSuggestionsCurrent")} {" | "}
                {preview.incoming.rejectedSuggestions}{" "}
                {localizeUi("ui.longTermMemory.memoryvault.backupRejectedSuggestionsIncoming")}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button ref={replaceButton} primary {...lock} onClick={() => void importBackup()}>
                  {localizeUi("ui.longTermMemory.memoryvault.replaceWithThisBackup")}
                </Button>
                <Button {...lock} onClick={closeRestore}>
                  {localizeUi("ui.longTermMemory.memoryvault.cancel")}
                </Button>
              </div>
            </>
          ) : (
            <>
              <p className="font-semibold">{localizeUi("ui.longTermMemory.memoryvault.restoreABackup")}</p>
              <p className="text-[var(--muted-foreground)]">
                {localizeUi("ui.longTermMemory.memoryvault.chooseBackupHint")}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  primary
                  {...lock}
                  onClick={() => {
                    if (!busy) fileInput.current?.click();
                  }}
                >
                  <Upload aria-hidden="true" size="0.875rem" />{" "}
                  {localizeUi("ui.longTermMemory.memoryvault.chooseBackup")}
                </Button>
                <Button {...lock} onClick={closeRestore}>
                  {localizeUi("ui.longTermMemory.memoryvault.cancel")}
                </Button>
              </div>
            </>
          )}
          <input
            ref={fileInput}
            type="file"
            aria-label={localizeUi("ui.longTermMemory.memoryvault.chooseBackup")}
            accept="application/json,.json"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void previewBackup(file);
            }}
          />
        </div>
      ) : null}
    </>
  );

  return { items, panel };
}
