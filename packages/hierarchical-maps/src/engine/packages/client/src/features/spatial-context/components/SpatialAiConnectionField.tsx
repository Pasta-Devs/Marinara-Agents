import { useEffect, useState } from "react";
import {
  parseAgentSettings,
  useSpatialAgentConfiguration,
  useSpatialAgentConfigurationSaving,
  useSpatialConnections,
  useUpdateSpatialAgentConfiguration,
} from "../../../hooks/use-spatial-context";
import { useSpatialMapTranslation } from "../localization";
import { SpatialConnectionOverrideSelect } from "./SpatialConnectionOverrideSelect";

/** The World Maps connection override, saved as soon as it changes. `busy` is the panel's own running request. */
export function useSpatialAiConnection(busy: boolean) {
  const { t } = useSpatialMapTranslation();
  const agentConfiguration = useSpatialAgentConfiguration();
  const connections = useSpatialConnections();
  const updateAgentConfiguration = useUpdateSpatialAgentConfiguration();
  // Switching between the AI tools closes one panel and opens the next, which has to wait for the same save.
  const saving = useSpatialAgentConfigurationSaving();
  const [connectionId, setConnectionId] = useState("");
  const [connectionSaved, setConnectionSaved] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);

  useEffect(() => {
    if (!agentConfiguration.isSuccess || saving) return;
    setConnectionId(agentConfiguration.data?.connectionId ?? "");
  }, [agentConfiguration.data, agentConfiguration.isSuccess, saving]);

  useEffect(() => {
    if (!connectionSaved) return;
    const timer = window.setTimeout(() => setConnectionSaved(false), 1_800);
    return () => window.clearTimeout(timer);
  }, [connectionSaved]);

  const change = async (nextConnectionId: string) => {
    const configuration = agentConfiguration.data;
    if (!configuration || saving || busy) return;
    const previousConnectionId = configuration.connectionId ?? "";
    const settings = parseAgentSettings(configuration.settings);
    setConnectionId(nextConnectionId);
    setConnectionSaved(false);
    setConnectionError(null);
    try {
      const saved = await updateAgentConfiguration.mutateAsync({
        description: configuration.description,
        phase: "pre_generation",
        connectionId: nextConnectionId || null,
        settings: {
          author: typeof settings.author === "string" && settings.author.trim() ? settings.author : "Pasta Devs",
        },
      });
      setConnectionId(saved.connectionId ?? "");
      setConnectionSaved(true);
    } catch (saveError) {
      setConnectionId(previousConnectionId);
      setConnectionError(saveError instanceof Error ? saveError.message : t("ui.worldMaps.connection.saveError"));
    }
  };

  return {
    connectionId,
    connections: connections.data ?? [],
    disabled: busy || saving || !agentConfiguration.isSuccess || connections.isLoading,
    saving,
    saved: connectionSaved,
    error: connectionError,
    change,
  };
}

interface SpatialAiConnectionFieldProps {
  id: string;
  connection: ReturnType<typeof useSpatialAiConnection>;
  chatConnectionId?: string | null;
  standalone?: boolean;
}

export function SpatialAiConnectionField({
  id,
  connection,
  chatConnectionId = null,
  standalone = false,
}: SpatialAiConnectionFieldProps) {
  const { t } = useSpatialMapTranslation();
  return (
    <div className="mb-4">
      <label className="text-xs font-semibold text-[var(--marinara-editor-title)]" htmlFor={id}>
        {t("ui.worldMaps.connection.aiLabel")}
      </label>
      <SpatialConnectionOverrideSelect
        id={id}
        ariaLabel={t("ui.worldMaps.connection.aiAriaLabel")}
        value={connection.connectionId}
        onChange={(nextConnectionId) => void connection.change(nextConnectionId)}
        connections={connection.connections}
        fallbackConnectionId={standalone ? null : chatConnectionId}
        fallbackLabel={standalone ? t("ui.worldMaps.connection.useDefault") : t("ui.worldMaps.connection.useChat")}
        disabled={connection.disabled}
        className="mt-2 min-h-11 w-full rounded-lg border border-[var(--marinara-chat-chrome-panel-border)] bg-[var(--background)] px-3 text-sm outline-none focus:border-[var(--marinara-chat-chrome-button-border-active)] focus:ring-2 focus:ring-[var(--marinara-chat-chrome-highlight-bg)] disabled:opacity-60"
      />
      <div className="mt-1 flex min-h-4 items-start justify-between gap-3 text-[0.625rem] text-[var(--marinara-editor-muted)]">
        <span>{t("ui.worldMaps.connection.help")}</span>
        <span className="shrink-0" aria-live="polite">
          {connection.saving
            ? t("ui.worldMaps.connection.saving")
            : connection.saved
              ? t("ui.worldMaps.connection.saved")
              : ""}
        </span>
      </div>
      {connection.error && (
        <p className="mt-1 text-xs text-[var(--destructive)]" role="alert">
          {connection.error}
        </p>
      )}
    </div>
  );
}
