import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../lib/api-client.js";
import { slpKeys } from "../../base/state/slp-query-keys.js";
import type { SlurpReusablePromptInstruction } from "../../base/state/slp-state-types.js";
import { currentMemoryStatus, type MemoryStatus as SlurpMemoryStatus } from "@social-kit/ltm-sharing";
import type {
  SlurpPromptBlocksResponse,
  SlurpPromptPreviewResponse,
  SlurpPromptResultPreviewResponse,
  SlurpPromptResultPreviewInput,
  SlurpSettings,
  SlurpSettingsUpdate,
} from "./slp-settings-contract.js";

export function useSlurpGenerationTimeZone() {
  return useQuery({
    queryKey: [...slpKeys.settings(), "generation-time-zone"] as const,
    queryFn: () => api.get<{ timeZone: string }>("/slurp2/settings/generation-time-zone"),
    staleTime: 30_000,
  });
}

export function useSlurpSettings() {
  return useQuery({
    queryKey: slpKeys.settings(),
    queryFn: () => api.get<SlurpSettings>("/slurp2/settings"),
    staleTime: 10_000,
  });
}
/** How many chats with a Creator have "Include Slurp activity" on (Settings → Carryover to chats). */
export function useSlurpCarryoverReach(enabled: boolean) {
  return useQuery({
    queryKey: [...slpKeys.settings(), "carryover-reach"] as const,
    queryFn: () => api.get<{ on: number; off: number }>("/slurp2/settings/carryover-reach"),
    enabled,
    staleTime: 30_000,
  });
}
/** How the last read of Long-Term Memory went, while Creators are allowed to read it. */
export function useSlurpMemoryStatus(enabled: boolean) {
  return useQuery({
    queryKey: [...slpKeys.settings(), "memory-status"] as const,
    queryFn: () =>
      currentMemoryStatus({
        read: () => api.get<{ status: SlurpMemoryStatus }>("/slurp2/settings/memory-status"),
        readLtm: () => api.get<{ longTermMemoryShareWithPackages?: boolean }>("/long-term-memory/settings"),
      }),
    enabled,
    staleTime: 30_000,
    // Long-Term Memory's own settings can turn sharing on without telling Slurp, so ask again on every open.
    refetchOnMount: "always",
  });
}
export function useSlurpSettingsDefaults() {
  return useQuery({
    queryKey: [...slpKeys.settings(), "defaults"] as const,
    queryFn: () => api.get<SlurpSettings>("/slurp2/settings/defaults"),
    staleTime: Infinity,
  });
}
export function useSlurpPromptBlocks() {
  return useQuery({
    queryKey: [...slpKeys.settings(), "prompt-blocks"] as const,
    queryFn: () => api.get<SlurpPromptBlocksResponse>("/slurp2/settings/prompt-blocks"),
    staleTime: Infinity,
  });
}
/**
 * What a prompt's blocks actually contain, for one Creator.
 *
 * A mutation rather than a query: it is asked for when a player opens a preview, not kept warm for
 * every prompt in the panel.
 */
export function useSlurpPromptBlockPreview() {
  return useMutation({
    mutationFn: (input: {
      promptId: string;
      creatorAccountId: string;
      promptBlocks?: unknown;
      promptInstructions?: SlurpReusablePromptInstruction[];
    }) => api.post<SlurpPromptPreviewResponse>("/slurp2/settings/prompt-blocks/preview", input),
  });
}
/**
 * Every block of one prompt, resolved for one Creator, kept current while the draft changes.
 * Read-only and model-free, so the studio can show it without a button.
 */
export function useSlurpLivePromptBlocks(
  input: {
    promptId: string;
    creatorAccountId: string;
    promptBlocks: unknown;
    promptInstructions: SlurpReusablePromptInstruction[];
  } | null,
) {
  return useQuery({
    queryKey: [...slpKeys.settings(), "live-prompt", input],
    queryFn: () => api.post<SlurpPromptPreviewResponse>("/slurp2/settings/prompt-blocks/preview", input),
    enabled: Boolean(input?.creatorAccountId),
    placeholderData: (previous) => previous,
    staleTime: 30_000,
  });
}
export function useSlurpPromptResultPreview() {
  return useMutation({
    mutationFn: (input: SlurpPromptResultPreviewInput) =>
      api.post<SlurpPromptResultPreviewResponse>("/slurp2/settings/prompt-blocks/generate-preview", input),
  });
}
export function useUpdateSlurpSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: SlurpSettingsUpdate) => api.patch<SlurpSettings>("/slurp2/settings", patch),
    onSuccess: (settings, patch) => {
      queryClient.setQueryData(slpKeys.settings(), settings);
      // An extension or pack switch changes what the feed, trends and Stir may show: drop their cached reads.
      if (Object.keys(patch).some((key) => key.startsWith("ext") || key === "trendsEnabled" || key === "contentPacks"))
        void queryClient.invalidateQueries({ queryKey: slpKeys.noodlerRoot() });
      return queryClient.invalidateQueries({ queryKey: slpKeys.noodlerFanStatus() });
    },
  });
}
/** The empty hub's one-tap fix: Creators only post on their own once automatic posting is on. */
export function useTurnOnSlurpAutoPosting(onError: (error: unknown) => void) {
  const update = useUpdateSlurpSettings();
  return () => update.mutate({ autoPostingScheduleEnabled: true }, { onError });
}
/** Put a built-in arc type back to its shipped state. */
export function useResetSlurpArcType() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<SlurpSettings>(`/slurp2/arc-library/${encodeURIComponent(id)}/reset`, {}),
    onSuccess: (settings) => queryClient.setQueryData(slpKeys.settings(), settings),
  });
}
