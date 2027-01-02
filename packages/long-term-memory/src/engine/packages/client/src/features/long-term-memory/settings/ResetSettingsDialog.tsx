import { useId } from "react";
import { Button, ModalDialog } from "../shared-controls";
import { useLtmTranslation } from "../localization";
import type { ResetRow } from "./settings-entries";

/** Shows a reset before it happens. With no rows there is nothing to confirm, only to close. */
export function ResetSettingsDialog({
  title,
  text,
  nextLabel,
  rows,
  confirmLabel,
  destructive = false,
  onConfirm,
  onClose,
}: {
  title: string;
  text: string;
  /** The heading of the column with the new values: a style's name, or "Default". */
  nextLabel: string;
  rows: ResetRow[];
  confirmLabel: string;
  /** Takes effect at once: Cancel has the focus instead of the reset. */
  destructive?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { t: localizeUi } = useLtmTranslation();
  const id = useId();
  const focusConfirm = rows.length > 0 && !destructive;
  return (
    <ModalDialog
      title={title}
      descriptionId={`${id}-text`}
      initialFocus="[data-ltm-reset-focus]"
      onCancel={onClose}
      panelClassName="max-w-lg"
      data-ltm-reset-dialog
    >
      <p id={`${id}-text`} className="text-sm text-[var(--muted-foreground)]">
        {text}
      </p>
      {rows.length ? (
        // The table scrolls by itself, so the buttons stay in view under a long list.
        <div className="overflow-y-auto" style={{ maxHeight: "min(26rem, 50vh)" }}>
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-xs text-[var(--muted-foreground)]">
                <th scope="col" className="py-2 pr-3 font-medium" style={{ width: "46%" }}>
                  {localizeUi("ui.longTermMemory.memorysettings.resetColumnSetting")}
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  {localizeUi("ui.longTermMemory.memorysettings.resetColumnNow")}
                </th>
                <th scope="col" className="py-2 font-medium">
                  {nextLabel}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.key}
                  data-ltm-reset-row={row.key}
                  className="border-t border-[var(--border)] tabular-nums"
                  style={{ verticalAlign: "top" }}
                >
                  <th scope="row" className="py-2 pr-3 font-normal">
                    {row.label}
                  </th>
                  <td className="break-words py-2 pr-3 text-[var(--muted-foreground)]">{row.now}</td>
                  <td className="break-words py-2 font-semibold">{row.next}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        {rows.length ? (
          <>
            <Button data-ltm-reset-focus={focusConfirm ? undefined : ""} onClick={onClose}>
              {localizeUi("ui.longTermMemory.memoryvault.cancel")}
            </Button>
            <Button
              primary={!destructive}
              destructive={destructive}
              data-ltm-reset-focus={focusConfirm ? "" : undefined}
              data-ltm-reset-confirm
              onClick={onConfirm}
            >
              {confirmLabel}
            </Button>
          </>
        ) : (
          <Button data-ltm-reset-focus onClick={onClose}>
            {localizeUi("ui.longTermMemory.memorysettings.resetClose")}
          </Button>
        )}
      </div>
    </ModalDialog>
  );
}
