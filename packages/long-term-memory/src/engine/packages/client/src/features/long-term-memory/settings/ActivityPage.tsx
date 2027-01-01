import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { errorMessage, invalidateLtmQueries, queryKeys, request, settingsQueryOptions } from "../api";
import { useLtmTranslation } from "../localization";
import type { LongTermMemoryDestinationProps } from "../types";
import ActivityView from "./ActivityView";

/** The Activity destination. Its record switch saves on its own, like the drawer's "Turn on". */
export default function ActivityPage(destinationProps: LongTermMemoryDestinationProps) {
  const { t: localizeUi } = useLtmTranslation();
  const queryClient = useQueryClient();
  const settings = useQuery(settingsQueryOptions);
  const [pendingValue, setPendingValue] = useState<boolean | null>(null);
  const busyRef = useRef(false);
  const change = async (value: boolean) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setPendingValue(value);
    try {
      await request("/settings", "PUT", { longTermMemoryDebug: value });
      await invalidateLtmQueries(queryClient, [queryKeys.settings]);
    } catch (error) {
      toast.error(errorMessage(error, localizeUi("ui.longTermMemory.activityview.recordRecallExplanationsFailed")));
    } finally {
      busyRef.current = false;
      setPendingValue(null);
    }
  };
  return (
    <div style={{ containerName: "ltm-memory-settings", containerType: "inline-size" }}>
      <ActivityView
        {...destinationProps}
        recording={{
          value: pendingValue ?? settings.data?.longTermMemoryDebug,
          locked: pendingValue !== null || !settings.data,
          change: (value) => void change(value),
        }}
      />
    </div>
  );
}
