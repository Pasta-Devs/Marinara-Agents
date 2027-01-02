import type { Lorebook, LorebookEntry, SpatialContextDefinition } from "@marinara-engine/shared";
import { SPATIAL_LOCATION_LORE_TOKEN_BUDGET } from "../../../../maps-shared/src/ai-suggestions";
import { createSpatialLoreResolver } from "../../../../maps-shared/src/lore-inside";
import type { SpatialHierarchyProfile } from "../../../../maps-shared/src/maps-model";

export type LoreEntryById = ReadonlyMap<string, Pick<LorebookEntry, "content">>;

/** The entries the narrator can get. A linked entry stays out while it, or its lorebook, is off for this chat. */
export function readableLoreEntries<T extends Pick<LorebookEntry, "id" | "lorebookId" | "enabled" | "content">>(
  entries: readonly T[],
  eligibleLorebooks: ReadonlyArray<Pick<Lorebook, "id">>,
): Map<string, T> {
  const lorebookIds = new Set(eligibleLorebooks.map((book) => book.id));
  return new Map(
    entries
      .filter((entry) => entry.enabled !== false && lorebookIds.has(entry.lorebookId))
      .map((entry) => [entry.id, entry]),
  );
}

/** Tokens of lore the narrator would get at each active place, inherited entries included. */
export function estimatedLoreTokensByPlace(
  definition: SpatialContextDefinition,
  hierarchyProfile: Pick<SpatialHierarchyProfile, "loreInside">,
  entryById: LoreEntryById,
): Map<string, number> {
  const resolver = createSpatialLoreResolver(definition, hierarchyProfile);
  return new Map(
    definition.locations
      .filter((location) => location.status === "active")
      .map((location) => [
        location.id,
        // The Engine counts with its own tokenizer; four characters per token is close enough for a warning.
        resolver
          .entryIds(location.id)
          .reduce((sum, entryId) => sum + Math.ceil((entryById.get(entryId)?.content.length ?? 0) / 4), 0),
      ]),
  );
}

/** The places that a change pushes over what the narrator reads. Places that were over it before are left out. */
export function placesNewlyOverLoreBudget(
  before: ReadonlyMap<string, number>,
  after: ReadonlyMap<string, number>,
): string[] {
  return Array.from(after).flatMap(([locationId, tokens]) =>
    tokens > SPATIAL_LOCATION_LORE_TOKEN_BUDGET && (before.get(locationId) ?? 0) <= SPATIAL_LOCATION_LORE_TOKEN_BUDGET
      ? [locationId]
      : [],
  );
}
