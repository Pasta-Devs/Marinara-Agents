import { z } from "zod";
import { SPATIAL_CONTEXT_LIMITS, type SpatialContextDefinition } from "@marinara-engine/shared";

// AI help for places that already exist. The editor sends the places as they are on screen, the server answers with
// suggestions by location ID, and nothing changes until the user applies the ticked ones to the unsaved map.

export const SPATIAL_SUGGESTION_PLACE_LIMIT = 120;
export const SPATIAL_SUGGESTION_ENTRY_LIMIT = 1_000;
export const SPATIAL_LORE_LINKS_PER_PLACE = 3;
/** What the Engine reserves for the current place's linked entries. Anything past it is skipped. */
export const SPATIAL_LOCATION_LORE_TOKEN_BUDGET = 2_048;

const idSchema = z.string().trim().min(1).max(200);

export const spatialSuggestionPlaceSchema = z
  .object({
    id: idSchema,
    name: z.string().max(SPATIAL_CONTEXT_LIMITS.maxNameLength),
    /** Names from the top of the map down to this place. */
    path: z.string().max(8_000),
    kind: z.string().max(40),
    description: z.string().max(SPATIAL_CONTEXT_LIMITS.maxDescriptionLength),
    lorebookEntryIds: z.array(idSchema).max(SPATIAL_CONTEXT_LIMITS.maxLorebookEntryIdsPerLocation),
  })
  .strict();

export const spatialLoreLinkRequestSchema = z
  .object({
    places: z.array(spatialSuggestionPlaceSchema).min(1).max(SPATIAL_SUGGESTION_PLACE_LIMIT),
    entryIds: z.array(idSchema).min(1).max(SPATIAL_SUGGESTION_ENTRY_LIMIT),
    debugMode: z.boolean().optional(),
  })
  .strict();

export type SpatialSuggestionPlace = z.infer<typeof spatialSuggestionPlaceSchema>;
export type SpatialLoreLinkRequest = z.infer<typeof spatialLoreLinkRequestSchema>;

export interface SpatialLoreLinkSuggestion {
  locationId: string;
  entryId: string;
  reason: string;
}

export interface SpatialLoreLinkResponse {
  suggestions: SpatialLoreLinkSuggestion[];
  consideredEntryCount: number;
  omittedEntryCount: number;
}

/** Adds links to the places that still exist. Never removes one, and never passes the per-place limit. */
export function applySpatialLoreLinks(
  definition: SpatialContextDefinition,
  links: ReadonlyArray<Pick<SpatialLoreLinkSuggestion, "locationId" | "entryId">>,
): SpatialContextDefinition {
  const entryIdsByLocation = new Map<string, string[]>();
  for (const link of links) {
    const entryIds = entryIdsByLocation.get(link.locationId);
    if (entryIds) entryIds.push(link.entryId);
    else entryIdsByLocation.set(link.locationId, [link.entryId]);
  }
  return {
    ...definition,
    locations: definition.locations.map((location) => {
      const added = entryIdsByLocation.get(location.id);
      if (!added) return location;
      return {
        ...location,
        lorebookEntryIds: Array.from(new Set([...location.lorebookEntryIds, ...added])).slice(
          0,
          SPATIAL_CONTEXT_LIMITS.maxLorebookEntryIdsPerLocation,
        ),
      };
    }),
  };
}
