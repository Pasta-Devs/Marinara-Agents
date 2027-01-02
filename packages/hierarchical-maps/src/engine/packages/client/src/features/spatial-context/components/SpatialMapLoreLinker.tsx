import { useMemo, useState } from "react";
import { AlertCircle } from "lucide-react";
import {
  resolveSpatialBreadcrumb,
  type Lorebook,
  type LorebookEntry,
  type SpatialContextDefinition,
} from "@marinara-engine/shared";
import {
  applySpatialLoreLinks,
  SPATIAL_LOCATION_LORE_TOKEN_BUDGET,
  SPATIAL_SUGGESTION_ENTRY_LIMIT,
  SPATIAL_SUGGESTION_PLACE_LIMIT,
  type SpatialLoreLinkResponse,
  type SpatialLoreLinkSuggestion,
} from "../../../../../maps-shared/src/ai-suggestions";
import {
  activePlacesInside,
  createSpatialLoreResolver,
  isLoreInside,
  setLoreInside,
} from "../../../../../maps-shared/src/lore-inside";
import { normalizeHierarchyProfile, type SpatialHierarchyProfile } from "../../../../../maps-shared/src/maps-model";
import { useSuggestSpatialLoreLinks } from "../../../hooks/use-spatial-context";
import { estimatedLoreTokensByPlace, placesNewlyOverLoreBudget, readableLoreEntries } from "../lore-budget";
import {
  hierarchyOrderedActiveLocations,
  placesInScope,
  suggestionsForPlaces,
  type SpatialPlaceScope,
} from "../place-options";
import { SpatialAiConnectionField, useSpatialAiConnection } from "./SpatialAiConnectionField";
import { SpatialAiSuggestionPanel } from "./SpatialAiSuggestionPanel";
import { eligibleSpatialLorebooks, SpatialLorebookChecklist } from "./SpatialLorebookChecklist";
import { SpatialLoreBudgetNote } from "./SpatialLoreBudgetNote";
import { SpatialLocationIcon } from "./SpatialLocationIcon";
import { SpatialPlaceScopeField } from "./SpatialPlaceScopeField";
import { SpatialSuggestionReview, useSuggestionTicks } from "./SpatialSuggestionReview";

interface SpatialMapLoreLinkerProps {
  chatId: string;
  chatConnectionId: string | null;
  definition: SpatialContextDefinition;
  hierarchyProfile: SpatialHierarchyProfile;
  preferredLocationId: string | null;
  lorebooks: Lorebook[];
  /** Undefined while the entries are still loading. */
  lorebookEntries: LorebookEntry[] | undefined;
  lorebookEntriesFailed: boolean;
  excludedLorebookIds: string[];
  debugMode: boolean;
  onClose: () => void;
  onApply: (definition: SpatialContextDefinition, hierarchyProfile: SpatialHierarchyProfile, linkCount: number) => void;
}

function suggestionKey(suggestion: SpatialLoreLinkSuggestion): string {
  return JSON.stringify([suggestion.locationId, suggestion.entryId]);
}

/** Suggests lorebook entries for the places that already exist. Only adds links, and only to the unsaved map. */
export function SpatialMapLoreLinker({
  chatId,
  chatConnectionId,
  definition,
  hierarchyProfile,
  preferredLocationId,
  lorebooks,
  lorebookEntries,
  lorebookEntriesFailed,
  excludedLorebookIds,
  debugMode,
  onClose,
  onApply,
}: SpatialMapLoreLinkerProps) {
  const suggest = useSuggestSpatialLoreLinks();
  const connection = useSpatialAiConnection(suggest.isPending);
  const placeOptions = useMemo(() => hierarchyOrderedActiveLocations(definition), [definition]);
  const placesInside = useMemo(() => activePlacesInside(definition), [definition]);
  const entryById = useMemo(
    () => new Map((lorebookEntries ?? []).map((entry) => [entry.id, entry])),
    [lorebookEntries],
  );
  const lorebookNames = useMemo(() => new Map(lorebooks.map((book) => [book.id, book.name])), [lorebooks]);
  const eligibleLorebooks = useMemo(
    () => eligibleSpatialLorebooks(lorebooks, excludedLorebookIds),
    [excludedLorebookIds, lorebooks],
  );
  const [scope, setScope] = useState<SpatialPlaceScope>("all");
  const [locationId, setLocationId] = useState(preferredLocationId ?? placeOptions[0]?.location.id ?? "");
  // Null until the user picks: then the books this map already links to are the ticked ones.
  const [pickedLorebookIds, setPickedLorebookIds] = useState<string[] | null>(null);
  const [result, setResult] = useState<SpatialLoreLinkResponse | null>(null);
  const ticks = useSuggestionTicks();
  const [error, setError] = useState<string | null>(null);

  const linkedLorebookIds = useMemo(() => {
    const ids = new Set(
      definition.locations.flatMap((location) =>
        location.lorebookEntryIds.flatMap((entryId) => entryById.get(entryId)?.lorebookId ?? []),
      ),
    );
    return eligibleLorebooks.filter((book) => ids.has(book.id)).map((book) => book.id);
  }, [definition.locations, eligibleLorebooks, entryById]);
  // A picked book can be disabled or excluded while the panel is open.
  const lorebookIds =
    pickedLorebookIds?.filter((id) => eligibleLorebooks.some((book) => book.id === id)) ?? linkedLorebookIds;
  const places = placesInScope(placeOptions, scope, locationId);
  const entryIds = (lorebookEntries ?? [])
    .filter(
      (entry) =>
        lorebookIds.includes(entry.lorebookId) &&
        entry.enabled !== false &&
        !entry.constant &&
        entry.content.trim().length > 0,
    )
    .map((entry) => entry.id);

  const reset = () => {
    setResult(null);
    setError(null);
  };
  const generate = async () => {
    reset();
    const resolver = createSpatialLoreResolver(definition, hierarchyProfile);
    try {
      const response = await suggest.mutateAsync({
        chatId,
        places: places.map((location) => ({
          id: location.id,
          name: location.name,
          path: resolveSpatialBreadcrumb(definition, location.id)
            .map(({ name }) => name)
            .join(" > "),
          kind: location.kind,
          description: location.description,
          lorebookEntryIds: location.lorebookEntryIds,
          parentId: location.parentId,
          placesInside: placesInside.get(location.id)?.length ?? 0,
          insideEntryIds: location.lorebookEntryIds.filter((entryId) =>
            isLoreInside(hierarchyProfile, location.id, entryId),
          ),
          inheritedEntryIds: resolver.inherited(location.id).map(({ entryId }) => entryId),
        })),
        entryIds: entryIds.slice(0, SPATIAL_SUGGESTION_ENTRY_LIMIT),
        debugMode,
      });
      ticks.reset();
      setResult(response);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "The AI could not make suggestions.");
    }
  };

  const suggestions = suggestionsForPlaces(result?.suggestions ?? [], places);
  // A suggestion can also turn on "Everywhere inside" for a link that is there already.
  const widenedCount = suggestions.filter(({ locationId: id, entryId }) =>
    definition.locations.find((location) => location.id === id)?.lorebookEntryIds.includes(entryId),
  ).length;
  const newCount = suggestions.length - widenedCount;
  const accepted = suggestions.filter((suggestion) => ticks.isTicked(suggestionKey(suggestion)));
  const nextDefinition = applySpatialLoreLinks(definition, accepted);
  const nextProfile = normalizeHierarchyProfile(
    accepted
      .filter((suggestion) => suggestion.inside)
      .reduce(
        (profile, suggestion) => setLoreInside(profile, suggestion.locationId, suggestion.entryId, true),
        hierarchyProfile,
      ),
    nextDefinition,
  );
  const readableEntries = useMemo(
    () => readableLoreEntries(lorebookEntries ?? [], eligibleLorebooks),
    [eligibleLorebooks, lorebookEntries],
  );
  const tokensByPlace = estimatedLoreTokensByPlace(nextDefinition, nextProfile, readableEntries);
  // Places with suggestions show their own warning. An "Everywhere inside" link can fill up places without any.
  const suggestedLocationIds = new Set(suggestions.map((suggestion) => suggestion.locationId));
  const otherFullPlaces = placesNewlyOverLoreBudget(
    estimatedLoreTokensByPlace(definition, hierarchyProfile, readableEntries),
    tokensByPlace,
  ).filter((id) => !suggestedLocationIds.has(id));
  const omittedEntryCount =
    (result?.omittedEntryCount ?? 0) + (result ? Math.max(0, entryIds.length - SPATIAL_SUGGESTION_ENTRY_LIMIT) : 0);

  return (
    <SpatialAiSuggestionPanel
      title="Link lore with AI"
      description="Find the lorebook entries that belong to each place. The narrator reads a linked entry while the story is at that place. An entry that fits a whole building or town can be linked once, for everywhere inside."
      generateLabel={result ? "Suggest again" : "Suggest links"}
      generateDisabled={
        suggest.isPending ||
        connection.saving ||
        entryIds.length === 0 ||
        places.length === 0 ||
        places.length > SPATIAL_SUGGESTION_PLACE_LIMIT
      }
      pending={suggest.isPending}
      error={error}
      emptyHint="Suggested links show up here. You choose which ones to add."
      onGenerate={() => void generate()}
      onClose={onClose}
      form={
        <>
          <SpatialAiConnectionField
            id="spatial-lore-connection"
            connection={connection}
            chatConnectionId={chatConnectionId}
          />
          <SpatialPlaceScopeField
            id="spatial-lore-place"
            options={placeOptions}
            scope={scope}
            locationId={locationId}
            placeCount={places.length}
            placeLimit={SPATIAL_SUGGESTION_PLACE_LIMIT}
            disabled={suggest.isPending}
            onScopeChange={(nextScope) => {
              setScope(nextScope);
              reset();
            }}
            onLocationChange={(nextLocationId) => {
              setLocationId(nextLocationId);
              reset();
            }}
          />
          <fieldset>
            <legend className="text-xs font-semibold text-[var(--marinara-editor-title)]">Lorebooks</legend>
            <div className="mt-2 rounded-lg border border-[var(--marinara-chat-chrome-panel-border)] bg-[var(--marinara-chat-chrome-panel-bg)] p-2">
              {eligibleLorebooks.length > 0 ? (
                <SpatialLorebookChecklist
                  lorebooks={eligibleLorebooks}
                  selectedIds={lorebookIds}
                  disabled={suggest.isPending}
                  onChange={(nextLorebookIds) => {
                    setPickedLorebookIds(nextLorebookIds);
                    reset();
                  }}
                />
              ) : (
                <p className="p-2 text-xs text-[var(--marinara-editor-muted)]">This chat has no lorebook to read.</p>
              )}
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[var(--marinara-editor-muted)]">
              {lorebookEntries === undefined
                ? lorebookEntriesFailed
                  ? "The lorebook entries could not be loaded. Reload the page and try again."
                  : "Lorebook entries are still loading."
                : lorebookIds.length === 0
                  ? "Choose at least one lorebook."
                  : `${entryIds.length} ${entryIds.length === 1 ? "entry" : "entries"}. Disabled and always-on entries are left out.`}
            </p>
          </fieldset>
        </>
      }
      review={
        result && (
          <SpatialSuggestionReview
            summary={
              <>
                {suggestions.length === 0
                  ? "The AI found no entry that is missing from these places."
                  : [
                      ...(newCount > 0 ? [`${newCount} new ${newCount === 1 ? "link" : "links"}.`] : []),
                      widenedCount > 0
                        ? `${widenedCount} existing ${widenedCount === 1 ? "link" : "links"} would be read everywhere inside.`
                        : "Existing links stay as they are.",
                    ].join(" ")}
                {omittedEntryCount > 0 &&
                  ` ${omittedEntryCount} ${omittedEntryCount === 1 ? "entry" : "entries"} did not fit into the request. Choose fewer lorebooks to include them.`}
                <SpatialLoreBudgetNote definition={definition} locationIds={otherFullPlaces} />
              </>
            }
            listLabel="Suggested links"
            keys={suggestions.map(suggestionKey)}
            ticks={ticks}
            applyLabel={(count) =>
              widenedCount > 0
                ? `Apply ${count} ${count === 1 ? "change" : "changes"}`
                : `Add ${count} ${count === 1 ? "link" : "links"}`
            }
            onApply={() => onApply(nextDefinition, nextProfile, accepted.length)}
          >
            {places.map((location) => {
              const rows = suggestions.filter((suggestion) => suggestion.locationId === location.id);
              if (rows.length === 0) return null;
              const tokens = tokensByPlace.get(location.id) ?? 0;
              const insideCount = placesInside.get(location.id)?.length ?? 0;
              return (
                <li
                  key={location.id}
                  className="rounded-lg border border-[var(--marinara-chat-chrome-panel-border)] bg-[var(--marinara-chat-chrome-panel-bg)] p-2"
                >
                  <p className="flex items-center gap-2 px-2 pt-1 text-xs font-semibold text-[var(--marinara-editor-title)]">
                    <SpatialLocationIcon icon={location.icon} className="text-base" />
                    <span className="min-w-0 flex-1 truncate">{location.name || "Untitled location"}</span>
                  </p>
                  {rows.map((row) => {
                    const entry = entryById.get(row.entryId);
                    return (
                      <label
                        key={row.entryId}
                        className="flex min-h-11 cursor-pointer items-start gap-2 rounded-lg px-2 py-2 text-xs hover:bg-[var(--marinara-chat-chrome-highlight-bg)]"
                      >
                        <input
                          type="checkbox"
                          className="mt-0.5"
                          checked={ticks.isTicked(suggestionKey(row))}
                          onChange={() => ticks.toggle(suggestionKey(row))}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium text-[var(--marinara-editor-title)]">
                            {entry?.name || "Untitled entry"}
                            {lorebookIds.length > 1 && entry && (
                              <span className="font-normal text-[var(--marinara-editor-muted)]">
                                {" "}
                                · {lorebookNames.get(entry.lorebookId)}
                              </span>
                            )}
                          </span>
                          {row.inside && (
                            <span className="mt-0.5 block font-medium text-[var(--marinara-editor-title)]">
                              Everywhere inside: {insideCount} {insideCount === 1 ? "place" : "places"}
                            </span>
                          )}
                          {row.reason && (
                            <span className="mt-0.5 block leading-relaxed text-[var(--marinara-editor-muted)]">
                              {row.reason}
                            </span>
                          )}
                        </span>
                      </label>
                    );
                  })}
                  {tokens > SPATIAL_LOCATION_LORE_TOKEN_BUDGET && (
                    <p className="flex items-start gap-2 px-2 pb-1 text-xs text-amber-300">
                      <AlertCircle size="0.75rem" className="mt-0.5 shrink-0" />
                      About {tokens.toLocaleString()} tokens of lore here. The narrator reads up to{" "}
                      {SPATIAL_LOCATION_LORE_TOKEN_BUDGET.toLocaleString()}, so some of it may be skipped.
                    </p>
                  )}
                </li>
              );
            })}
          </SpatialSuggestionReview>
        )
      }
    />
  );
}
