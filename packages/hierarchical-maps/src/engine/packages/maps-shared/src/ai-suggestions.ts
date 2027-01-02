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
    parentId: idSchema.nullable(),
    /** How many active places are inside this one, at any depth. */
    placesInside: z.number().int().min(0),
    /** The linked entries that also count for the places inside. */
    insideEntryIds: z.array(idSchema).max(SPATIAL_CONTEXT_LIMITS.maxLorebookEntryIdsPerLocation),
    /** Entries this place gets from the places around it. */
    inheritedEntryIds: z.array(idSchema).max(SPATIAL_SUGGESTION_ENTRY_LIMIT),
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
  /** The link counts for the places inside too. The entry may already be linked there without that. */
  inside?: true;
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

/** Rewritten text is long, so one edit request takes fewer places than a link request. */
export const SPATIAL_EDIT_PLACE_LIMIT = 60;
export const SPATIAL_EDIT_REQUEST_LENGTH = 4_000;
export const SPATIAL_EDIT_FIELDS = ["name", "description", "modelMemory", "icon"] as const;
export type SpatialEditField = (typeof SPATIAL_EDIT_FIELDS)[number];

export const spatialEditablePlaceSchema = z
  .object({
    id: idSchema,
    path: z.string().max(8_000),
    kind: z.string().max(40),
    name: z.string().max(SPATIAL_CONTEXT_LIMITS.maxNameLength),
    description: z.string().max(SPATIAL_CONTEXT_LIMITS.maxDescriptionLength),
    modelMemory: z.string().max(SPATIAL_CONTEXT_LIMITS.maxModelMemoryLength),
    icon: z.string().max(2_000),
  })
  .strict();

export const spatialPlaceEditRequestSchema = z
  .object({
    places: z.array(spatialEditablePlaceSchema).min(1).max(SPATIAL_EDIT_PLACE_LIMIT),
    fields: z.array(z.enum(SPATIAL_EDIT_FIELDS)).min(1).max(SPATIAL_EDIT_FIELDS.length),
    request: z.string().trim().min(1).max(SPATIAL_EDIT_REQUEST_LENGTH),
    debugMode: z.boolean().optional(),
  })
  .strict();

export type SpatialEditablePlace = z.infer<typeof spatialEditablePlaceSchema>;
export type SpatialPlaceEditRequest = z.infer<typeof spatialPlaceEditRequestSchema>;

/** One changed field of one place. `before` is the text the model was given. */
export interface SpatialPlaceEdit {
  locationId: string;
  field: SpatialEditField;
  before: string;
  after: string;
}

export interface SpatialPlaceEditResponse {
  edits: SpatialPlaceEdit[];
}

/** Writes the edits into the map. A field that no longer holds the text the model was given is left alone. */
export function applySpatialPlaceEdits(
  definition: SpatialContextDefinition,
  edits: readonly SpatialPlaceEdit[],
): { definition: SpatialContextDefinition; appliedCount: number } {
  let appliedCount = 0;
  const locations = definition.locations.map((location) => {
    const next = { ...location };
    let changed = false;
    for (const edit of edits) {
      if (edit.locationId !== location.id || (location[edit.field] ?? "") !== edit.before) continue;
      next[edit.field] = edit.after;
      changed = true;
      appliedCount += 1;
    }
    return changed ? next : location;
  });
  return { definition: { ...definition, locations }, appliedCount };
}
