import { useMemo, useState } from "react";
import { AlertCircle } from "lucide-react";
import { resolveSpatialBreadcrumb, type SpatialContextDefinition } from "@marinara-engine/shared";
import {
  applySpatialPlaceEdits,
  SPATIAL_EDIT_FIELDS,
  SPATIAL_EDIT_PLACE_LIMIT,
  SPATIAL_EDIT_REQUEST_LENGTH,
  type SpatialEditField,
  type SpatialPlaceEdit,
} from "../../../../../maps-shared/src/ai-suggestions";
import { useSuggestSpatialPlaceEdits } from "../../../hooks/use-spatial-context";
import {
  hierarchyOrderedActiveLocations,
  placesInScope,
  suggestionsForPlaces,
  type SpatialPlaceScope,
} from "../place-options";
import { SpatialAiConnectionField, useSpatialAiConnection } from "./SpatialAiConnectionField";
import { SpatialAiSuggestionPanel } from "./SpatialAiSuggestionPanel";
import { SpatialLocationIcon } from "./SpatialLocationIcon";
import { SpatialPlaceScopeField } from "./SpatialPlaceScopeField";
import { SpatialSuggestionReview, useSuggestionTicks } from "./SpatialSuggestionReview";

const FIELD_LABELS: Record<SpatialEditField, string> = {
  name: "Name",
  description: "Public description",
  modelMemory: "Private model memory",
  icon: "Icon",
};

interface SpatialMapPlaceEditorProps {
  chatId: string;
  chatConnectionId: string | null;
  definition: SpatialContextDefinition;
  preferredLocationId: string | null;
  debugMode: boolean;
  onClose: () => void;
  onApply: (definition: SpatialContextDefinition, appliedCount: number) => void;
}

function editKey(edit: SpatialPlaceEdit): string {
  return JSON.stringify([edit.locationId, edit.field]);
}

/** Rewrites the text of places that already exist. Never adds, removes, moves or connects a place. */
export function SpatialMapPlaceEditor({
  chatId,
  chatConnectionId,
  definition,
  preferredLocationId,
  debugMode,
  onClose,
  onApply,
}: SpatialMapPlaceEditorProps) {
  const suggest = useSuggestSpatialPlaceEdits();
  const connection = useSpatialAiConnection(suggest.isPending);
  const ticks = useSuggestionTicks();
  const placeOptions = useMemo(() => hierarchyOrderedActiveLocations(definition), [definition]);
  const [scope, setScope] = useState<SpatialPlaceScope>("place");
  const [locationId, setLocationId] = useState(preferredLocationId ?? placeOptions[0]?.location.id ?? "");
  const [fields, setFields] = useState<SpatialEditField[]>(["description", "modelMemory"]);
  const [request, setRequest] = useState("");
  const [suggestedEdits, setEdits] = useState<SpatialPlaceEdit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const places = placesInScope(placeOptions, scope, locationId);
  const edits = suggestedEdits && suggestionsForPlaces(suggestedEdits, places);

  const reset = () => {
    setEdits(null);
    setError(null);
  };
  const generate = async () => {
    reset();
    try {
      const response = await suggest.mutateAsync({
        chatId,
        places: places.map((location) => ({
          id: location.id,
          path: resolveSpatialBreadcrumb(definition, location.id)
            .map(({ name }) => name)
            .join(" > "),
          kind: location.kind,
          name: location.name,
          description: location.description,
          modelMemory: location.modelMemory ?? "",
          icon: location.icon ?? "",
        })),
        fields,
        request: request.trim(),
        debugMode,
      });
      ticks.reset();
      setEdits(response.edits);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "The AI could not make suggestions.");
    }
  };
  const apply = () => {
    const result = applySpatialPlaceEdits(
      definition,
      (edits ?? []).filter((edit) => ticks.isTicked(editKey(edit))),
    );
    if (result.appliedCount === 0) {
      setEdits(null);
      setError("These places changed in the meantime. Ask for new suggestions.");
      return;
    }
    onApply(result.definition, result.appliedCount);
  };

  return (
    <SpatialAiSuggestionPanel
      title="Edit places with AI"
      description="Say what should change. The AI rewrites text of places you already have; it never adds, removes or moves a place."
      generateLabel={edits ? "Suggest again" : "Suggest edits"}
      generateDisabled={
        suggest.isPending ||
        connection.saving ||
        request.trim().length === 0 ||
        fields.length === 0 ||
        places.length === 0 ||
        places.length > SPATIAL_EDIT_PLACE_LIMIT
      }
      pending={suggest.isPending}
      error={error}
      emptyHint="Every change shows up here with the old text above it. You choose which ones to keep."
      onGenerate={() => void generate()}
      onClose={onClose}
      form={
        <>
          <SpatialAiConnectionField
            id="spatial-edit-connection"
            connection={connection}
            chatConnectionId={chatConnectionId}
          />
          <SpatialPlaceScopeField
            id="spatial-edit-place"
            options={placeOptions}
            scope={scope}
            locationId={locationId}
            placeCount={places.length}
            placeLimit={SPATIAL_EDIT_PLACE_LIMIT}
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
          <label className="text-xs font-semibold text-[var(--marinara-editor-title)]" htmlFor="spatial-edit-request">
            What should change?
          </label>
          <textarea
            id="spatial-edit-request"
            value={request}
            maxLength={SPATIAL_EDIT_REQUEST_LENGTH}
            disabled={suggest.isPending}
            onChange={(event) => setRequest(event.target.value)}
            rows={4}
            placeholder="It is winter now. Add snow outside and cosy details inside."
            className="mt-2 w-full resize-y rounded-lg border border-[var(--marinara-chat-chrome-panel-border)] bg-[var(--background)] px-3 py-2.5 text-sm leading-relaxed outline-none focus:border-[var(--marinara-chat-chrome-button-border-active)] focus:ring-2 focus:ring-[var(--marinara-chat-chrome-highlight-bg)] disabled:opacity-60"
          />
          <fieldset className="mt-4">
            <legend className="text-xs font-semibold text-[var(--marinara-editor-title)]">May change</legend>
            <div className="mt-1 grid grid-cols-2 gap-x-2">
              {SPATIAL_EDIT_FIELDS.map((field) => (
                <label key={field} className="flex min-h-11 cursor-pointer items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={fields.includes(field)}
                    disabled={suggest.isPending}
                    onChange={() => {
                      setFields((current) =>
                        SPATIAL_EDIT_FIELDS.filter((option) =>
                          option === field ? !current.includes(option) : current.includes(option),
                        ),
                      );
                      reset();
                    }}
                  />
                  {FIELD_LABELS[field]}
                </label>
              ))}
            </div>
            {definition.ownerMode === "game" && fields.includes("name") && (
              <p className="mt-1 flex items-start gap-2 text-xs text-amber-300">
                <AlertCircle size="0.75rem" className="mt-0.5 shrink-0" />
                Game maps are matched to places by name. A renamed place can lose its match.
              </p>
            )}
          </fieldset>
        </>
      }
      review={
        edits && (
          <SpatialSuggestionReview
            summary={
              edits.length === 0
                ? "The AI found nothing to change. Try a more exact request, or allow more fields."
                : `${edits.length} ${edits.length === 1 ? "change" : "changes"}. Links, pictures and positions stay as they are.`
            }
            listLabel="Suggested edits"
            keys={edits.map(editKey)}
            ticks={ticks}
            applyLabel={(count) => `Apply ${count} ${count === 1 ? "change" : "changes"}`}
            onApply={apply}
          >
            {places.map((location) => {
              const rows = edits.filter((edit) => edit.locationId === location.id);
              if (rows.length === 0) return null;
              return (
                <li
                  key={location.id}
                  className="rounded-lg border border-[var(--marinara-chat-chrome-panel-border)] bg-[var(--marinara-chat-chrome-panel-bg)] p-2"
                >
                  <p className="flex items-center gap-2 px-2 pt-1 text-xs font-semibold text-[var(--marinara-editor-title)]">
                    <SpatialLocationIcon icon={location.icon} className="text-base" />
                    <span className="min-w-0 flex-1 truncate">{location.name || "Untitled location"}</span>
                  </p>
                  {rows.map((edit) => (
                    <label
                      key={edit.field}
                      className="flex min-h-11 cursor-pointer items-start gap-2 rounded-lg px-2 py-2 text-xs hover:bg-[var(--marinara-chat-chrome-highlight-bg)]"
                    >
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={ticks.isTicked(editKey(edit))}
                        onChange={() => ticks.toggle(editKey(edit))}
                      />
                      <span className="min-w-0 flex-1 break-words leading-relaxed">
                        <span className="block font-medium text-[var(--marinara-editor-title)]">
                          {FIELD_LABELS[edit.field]}
                        </span>
                        <span className="mt-1 block whitespace-pre-wrap text-[var(--marinara-editor-muted)]">
                          <span className="font-semibold">Before: </span>
                          {edit.before || "Empty"}
                        </span>
                        <span className="mt-1 block whitespace-pre-wrap text-[var(--marinara-editor-title)]">
                          <span className="font-semibold">After: </span>
                          {edit.after}
                        </span>
                      </span>
                    </label>
                  ))}
                </li>
              );
            })}
          </SpatialSuggestionReview>
        )
      }
    />
  );
}
