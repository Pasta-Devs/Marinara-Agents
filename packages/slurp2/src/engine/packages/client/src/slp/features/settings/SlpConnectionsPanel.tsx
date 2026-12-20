import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";

import { BackstagePageHeader } from "../../modules/settings/SlpSettingsKit";
import { Field, SettingsGroup } from "../../modules/settings/SlpSettingsControls";
import { Select } from "../../../components/ui/Select";
import { errorMessage } from "../../modules/settings/slp-backstage-format";
import type { SlpBackstagePageProps } from "../backstage/slp-backstage-contract";

type Connection = { id: string; name?: string; model?: string; provider?: string };

/**
 * Every model Slurp uses, one row per job. A row says
 * what the model does; the status under the picker only speaks up when a fallback is in use.
 */
export function SlpConnectionsPanel({
  t,
  settings,
  update,
  connectionsQuery,
  imageSettings,
  imageSettingsQuery,
  updateImages,
}: SlpBackstagePageProps) {
  const connections = (connectionsQuery.data ?? []) as Connection[];
  const textConnections = connections.filter((connection) => connection.provider !== "image_generation");
  const imageConnections = connections.filter((connection) => connection.provider === "image_generation");
  const label = (connection: Connection) => connection.name ?? connection.model ?? connection.id;
  const picker = ({
    label: fieldLabel,
    value,
    available,
    fallback,
    emptyLabel,
    disabled = false,
    onChange,
  }: {
    label: string;
    value: string | null | undefined;
    available: Connection[];
    fallback: string;
    emptyLabel: string;
    disabled?: boolean;
    onChange: (id: string | null) => void;
  }) => {
    const missing = Boolean(value) && !available.some((connection) => connection.id === value);
    const note = !value
      ? t("ui.slurp.settings.connections.usingDefault", { fallback })
      : missing
        ? t("ui.slurp.settings.connections.unavailableStatus", { fallback })
        : null;
    return (
      <>
        <Select
          label={fieldLabel}
          // A saved connection that no longer exists has no option: the field shows it as the placeholder.
          value={value ?? ""}
          placeholder={missing ? t("ui.slurp.settings.connections.unavailableOption", { id: value }) : undefined}
          disabled={disabled || connectionsQuery.isLoading || connectionsQuery.isError}
          onChange={(next) => onChange(next || null)}
          className="min-h-11 w-full rounded-lg border border-[var(--slurp-outline)] bg-[var(--slurp-canvas)] px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--slurp-focus)] disabled:opacity-50 sm:text-sm"
          options={[
            { value: "", label: emptyLabel },
            ...available.map((connection) => ({ value: connection.id, label: label(connection) })),
          ]}
        />
        <span
          className={`mt-1.5 inline-flex items-center gap-1 text-xs font-normal ${note ? (missing ? "text-[var(--slurp-warning)]" : "text-[var(--slurp-muted)]") : "text-[var(--slurp-success)]"}`}
        >
          {note && missing ? (
            <AlertTriangle size={13} aria-hidden="true" />
          ) : (
            !note && <CheckCircle2 size={13} aria-hidden="true" />
          )}
          {note ?? t("ui.slurp.settings.connections.configured")}
        </span>
      </>
    );
  };
  const useDefault = t("ui.slurp.settings.connections.useDefault");
  return (
    <div className="space-y-4">
      <BackstagePageHeader detail={t("ui.slurp.settings.connections.detail")} />
      {connectionsQuery.isError && (
        <div
          role="alert"
          className="rounded-lg bg-[var(--slurp-surface-raised)] p-4 text-sm text-[var(--slurp-warning)] ring-1 ring-inset ring-[var(--slurp-outline)]"
        >
          <p>{t("ui.slurp.settings.connections.loadError")}</p>
          <button
            type="button"
            className="mt-3 min-h-11 rounded-md border border-[var(--slurp-outline)] px-3"
            onClick={() => void connectionsQuery.refetch()}
          >
            {t("capabilities.actions.tryAgain")}
          </button>
        </div>
      )}
      <SettingsGroup title={t("ui.slurp.settings.connections.textGroup")}>
        <Field
          settingKey="generationConnectionId"
          label={t("ui.slurp.settings.connections.textGeneration")}
          detail={t("ui.slurp.settings.connections.textGenerationUse")}
        >
          {picker({
            label: t("ui.slurp.settings.connections.textGeneration"),
            value: settings.generationConnectionId,
            available: textConnections,
            fallback: t("ui.slurp.settings.connections.defaultText"),
            emptyLabel: useDefault,
            onChange: (id) => void update("generationConnectionId", id),
          })}
        </Field>
        <Field
          label={t("ui.slurp.settings.connections.aiWriting")}
          detail={t("ui.slurp.settings.connections.aiWritingUse")}
        >
          {picker({
            label: t("ui.slurp.settings.connections.aiWriting"),
            value: settings.modelBudget.connectionId,
            available: textConnections,
            // The server falls back to the text generation connection, not the Engine default.
            fallback: t("ui.slurp.settings.connections.textGenerationFallback"),
            emptyLabel: useDefault,
            onChange: (id) => void update("modelBudget", { ...settings.modelBudget, connectionId: id }),
          })}
        </Field>
        <Field
          settingKey="pageConnectionId"
          label={t("ui.slurp.settings.connections.creatorPages")}
          detail={t("ui.slurp.settings.connections.creatorPagesUse")}
        >
          {picker({
            label: t("ui.slurp.settings.connections.creatorPages"),
            value: settings.pageConnectionId,
            available: textConnections,
            fallback: t("ui.slurp.settings.connections.aiWritingFallback"),
            emptyLabel: useDefault,
            onChange: (id) => void update("pageConnectionId", id),
          })}
        </Field>
        <Field
          label={t("ui.slurp.settings.connections.imageContext")}
          detail={t("ui.slurp.settings.connections.imageContextUse")}
        >
          {picker({
            label: t("ui.slurp.settings.connections.imageContext"),
            value: settings.imageContextConnectionId,
            available: textConnections,
            fallback: t("ui.slurp.settings.connections.defaultText"),
            emptyLabel: useDefault,
            onChange: (id) => void update("imageContextConnectionId", id),
          })}
        </Field>
      </SettingsGroup>
      <SettingsGroup title={t("ui.slurp.settings.connections.imageGroup")}>
        <Field
          label={t("ui.slurp.settings.connections.imageGeneration")}
          detail={t("ui.slurp.settings.images.globalConnectionDetail")}
        >
          {picker({
            label: t("ui.slurp.settings.connections.imageGeneration"),
            value: imageSettings?.defaultConnectionId,
            available: imageConnections,
            fallback: t("ui.slurp.settings.connections.defaultImage"),
            emptyLabel: t("ui.slurp.settings.images.engineDefault"),
            disabled: imageSettingsQuery.isLoading || imageSettingsQuery.isError || updateImages.isPending,
            onChange: (id) =>
              updateImages.mutate(
                { defaultConnectionId: id },
                { onError: (error) => toast.error(errorMessage(error)) },
              ),
          })}
        </Field>
        <Field
          label={t("ui.slurp.settings.connections.adImages")}
          detail={t("ui.slurp.settings.connections.adImagesUse")}
        >
          {picker({
            label: t("ui.slurp.settings.connections.adImages"),
            value: settings.inlineAdsImageConnectionId,
            available: imageConnections,
            fallback: t("ui.slurp.settings.connections.imageGeneration"),
            emptyLabel: useDefault,
            onChange: (id) => void update("inlineAdsImageConnectionId", id),
          })}
        </Field>
      </SettingsGroup>
    </div>
  );
}
