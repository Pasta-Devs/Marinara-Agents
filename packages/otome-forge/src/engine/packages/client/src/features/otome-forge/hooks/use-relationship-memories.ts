import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useOtomeApi } from "../api";
import type { RelationshipMemory, RelationshipMemoryEdit } from "../shared/api-types";
import { runPath } from "./use-reader";

type Journal = { memories: RelationshipMemory[] };

/** Read again on each visit so a chapter played since the last visit contributes its new memories. */
export function useRelationshipMemories(runKey: string) {
  const otome = useOtomeApi();
  const client = useQueryClient();
  const queryKey = ["otome-forge", "relationship-memories", runKey];
  const path = `${runPath(runKey)}/memory/relationships`;
  const list = useQuery({
    queryKey,
    queryFn: ({ signal }) => otome.get<Journal>(path, {}, { signal }),
    staleTime: 0,
  });
  const save = useMutation({
    networkMode: "always",
    mutationFn: (change: RelationshipMemoryEdit) => otome.post<Journal>(path, change),
    onSuccess: async (journal) => {
      // A read already in flight must not put an earlier version of this memory back.
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, journal);
    },
  });
  return { list, save, error: save.isError ? otome.errorMessage(save.error) : null };
}
