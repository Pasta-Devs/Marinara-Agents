import { AlertCircle } from "lucide-react";
import type { SpatialContextDefinition } from "@marinara-engine/shared";
import { SPATIAL_LOCATION_LORE_TOKEN_BUDGET } from "../../../../../maps-shared/src/ai-suggestions";

/** Names the places that would get more lore than the narrator reads. */
export function SpatialLoreBudgetNote({
  definition,
  locationIds,
}: {
  definition: SpatialContextDefinition;
  locationIds: readonly string[];
}) {
  if (locationIds.length === 0) return null;
  const names = definition.locations
    .filter((location) => locationIds.includes(location.id))
    .map((location) => location.name || "Untitled location");
  return (
    <p className="flex items-start gap-2 text-xs leading-relaxed text-amber-300" role="status">
      <AlertCircle size="0.75rem" className="mt-0.5 shrink-0" />
      <span>
        {names.length === 1 ? "This place" : "These places"} would pass the{" "}
        {SPATIAL_LOCATION_LORE_TOKEN_BUDGET.toLocaleString()} tokens of lore the narrator reads, so some of it may be
        skipped: {names.join(", ")}.
      </span>
    </p>
  );
}
