import { compareSpatialLocations, type SpatialContextDefinition, type SpatialLocation } from "@marinara-engine/shared";

export interface SpatialPlaceOption {
  location: SpatialLocation;
  depth: number;
}

/** Every active place, each parent followed by what is inside it. */
export function hierarchyOrderedActiveLocations(definition: SpatialContextDefinition): SpatialPlaceOption[] {
  const activeLocations = definition.locations.filter((location) => location.status === "active");
  const activeIds = new Set(activeLocations.map((location) => location.id));
  const childrenByParent = new Map<string | null, SpatialLocation[]>();

  for (const location of activeLocations) {
    const parentId = location.parentId && activeIds.has(location.parentId) ? location.parentId : null;
    const siblings = childrenByParent.get(parentId) ?? [];
    siblings.push(location);
    childrenByParent.set(parentId, siblings);
  }
  for (const siblings of childrenByParent.values()) siblings.sort(compareSpatialLocations);

  const ordered: SpatialPlaceOption[] = [];
  const visited = new Set<string>();
  const visit = (location: SpatialLocation, depth: number) => {
    if (visited.has(location.id)) return;
    visited.add(location.id);
    ordered.push({ location, depth });
    for (const child of childrenByParent.get(location.id) ?? []) visit(child, depth + 1);
  };

  for (const root of childrenByParent.get(null) ?? []) visit(root, 0);
  for (const location of [...activeLocations].sort(compareSpatialLocations)) visit(location, 0);
  return ordered;
}

export function hierarchyOptionLabel(location: SpatialLocation, depth: number): string {
  if (depth === 0) return location.name;
  return `${"\u00a0\u00a0".repeat(depth)}└─ ${location.name}`;
}

export type SpatialPlaceScope = "place" | "inside" | "all";

/** The places an AI tool works on: one, one with everything inside it, or the whole map. */
export function placesInScope(
  options: SpatialPlaceOption[],
  scope: SpatialPlaceScope,
  locationId: string,
): SpatialLocation[] {
  if (scope === "all") return options.map(({ location }) => location);
  const start = options.findIndex(({ location }) => location.id === locationId);
  if (start < 0) return [];
  if (scope === "place") return [options[start]!.location];
  // The options are in tree order, so everything inside a place directly follows it.
  const end = options.findIndex(({ depth }, index) => index > start && depth <= options[start]!.depth);
  return options.slice(start, end < 0 ? undefined : end).map(({ location }) => location);
}

/**
 * The suggestions for places that are still on the list. The map can change while they are open for review, and a place that
 * left the list takes its suggestions with it, so nothing is applied that the user cannot see.
 */
export function suggestionsForPlaces<T extends { locationId: string }>(
  suggestions: readonly T[],
  places: ReadonlyArray<Pick<SpatialLocation, "id">>,
): T[] {
  const placeIds = new Set(places.map(({ id }) => id));
  return suggestions.filter(({ locationId }) => placeIds.has(locationId));
}
