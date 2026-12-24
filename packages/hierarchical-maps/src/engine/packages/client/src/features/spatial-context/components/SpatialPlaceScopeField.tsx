import { Select } from "../../../components/ui/Select";
import { SPATIAL_SUGGESTION_PLACE_LIMIT } from "../../../../../maps-shared/src/ai-suggestions";
import { cn } from "../package-utils";
import { hierarchyOptionLabel, type SpatialPlaceOption, type SpatialPlaceScope } from "../place-options";

const SCOPES: Array<{ value: SpatialPlaceScope; label: string }> = [
  { value: "place", label: "One place" },
  { value: "inside", label: "Everything inside" },
  { value: "all", label: "Whole map" },
];

interface SpatialPlaceScopeFieldProps {
  id: string;
  options: SpatialPlaceOption[];
  scope: SpatialPlaceScope;
  locationId: string;
  placeCount: number;
  disabled: boolean;
  onScopeChange: (scope: SpatialPlaceScope) => void;
  onLocationChange: (locationId: string) => void;
}

/** Which places an AI tool works on. */
export function SpatialPlaceScopeField({
  id,
  options,
  scope,
  locationId,
  placeCount,
  disabled,
  onScopeChange,
  onLocationChange,
}: SpatialPlaceScopeFieldProps) {
  return (
    <fieldset className="mb-4">
      <legend className="text-xs font-semibold text-[var(--marinara-editor-title)]">Places</legend>
      <div className="mt-2 grid grid-cols-3 gap-2">
        {SCOPES.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={scope === option.value}
            disabled={disabled}
            onClick={() => onScopeChange(option.value)}
            className={cn(
              "min-h-11 rounded-lg border px-2 text-xs font-semibold transition-colors duration-200 disabled:opacity-60",
              scope === option.value
                ? "border-[var(--marinara-chat-chrome-button-border-active)] bg-[var(--marinara-chat-chrome-highlight-bg)] text-[var(--marinara-chat-chrome-button-text-active)]"
                : "border-[var(--marinara-chat-chrome-panel-border)] bg-[var(--marinara-chat-chrome-panel-bg)] text-[var(--marinara-editor-muted)]",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
      {scope !== "all" && (
        <Select
          id={id}
          label="Location"
          value={locationId}
          disabled={disabled}
          onChange={onLocationChange}
          options={options.map(({ location, depth }) => ({
            value: location.id,
            label: hierarchyOptionLabel(location, depth),
          }))}
          className="mt-2 min-h-11 w-full rounded-lg border border-[var(--marinara-chat-chrome-panel-border)] bg-[var(--background)] px-3 text-sm outline-none focus:border-[var(--marinara-chat-chrome-button-border-active)] focus:ring-2 focus:ring-[var(--marinara-chat-chrome-highlight-bg)] disabled:opacity-60"
        />
      )}
      <p className="mt-2 text-xs text-[var(--marinara-editor-muted)]">
        {placeCount} {placeCount === 1 ? "place" : "places"}
      </p>
      {placeCount > SPATIAL_SUGGESTION_PLACE_LIMIT && (
        <p className="mt-1 text-xs text-amber-300" role="alert">
          One request can take up to {SPATIAL_SUGGESTION_PLACE_LIMIT} places. Pick a smaller part of the map.
        </p>
      )}
    </fieldset>
  );
}
