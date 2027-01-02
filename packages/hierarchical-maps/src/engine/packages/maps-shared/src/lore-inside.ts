import { SPATIAL_CONTEXT_LIMITS, type SpatialContextDefinition, type SpatialLocation } from "@marinara-engine/shared";

// "Everywhere inside": a lore link that counts for every place inside its place too. The link itself stays an ordinary entry
// of `lorebookEntryIds`; the hierarchy profile only says which of those links reach further in.

/** Entry IDs per location ID. */
export type SpatialLoreInside = Record<string, string[]>;

type LoreLocation = Pick<SpatialLocation, "id" | "parentId" | "status" | "lorebookEntryIds">;
type LoreMap = { locations: readonly LoreLocation[] };
type LoreProfile = { loreInside?: SpatialLoreInside } | null | undefined;

export interface SpatialInheritedLore {
  entryId: string;
  fromLocationId: string;
}

function flaggedEntryIds(loreInside: SpatialLoreInside | undefined, locationId: string): readonly string[] {
  return loreInside && Object.hasOwn(loreInside, locationId) ? loreInside[locationId]! : [];
}

export function isLoreInside(profile: LoreProfile, locationId: string, entryId: string): boolean {
  return flaggedEntryIds(profile?.loreInside, locationId).includes(entryId);
}

/** Keeps only flags whose link still exists, in map order, so two equal maps also compare equal as text. */
export function pruneLoreInside(
  loreInside: SpatialLoreInside | undefined,
  definition: LoreMap,
): SpatialLoreInside | undefined {
  if (!loreInside) return undefined;
  const kept = definition.locations.flatMap((location): Array<[string, string[]]> => {
    const flagged = new Set(flaggedEntryIds(loreInside, location.id));
    const entryIds = location.lorebookEntryIds.filter((entryId) => flagged.has(entryId));
    return entryIds.length > 0 ? [[location.id, entryIds]] : [];
  });
  return kept.length > 0 ? Object.fromEntries(kept) : undefined;
}

/** Sets the flags in a profile. A profile without any does not carry the field, so older versions can read it. */
export function withLoreInside<T extends { loreInside?: SpatialLoreInside }>(
  profile: T,
  loreInside: SpatialLoreInside | undefined,
): T {
  const { loreInside: _previous, ...rest } = profile;
  return (loreInside && Object.keys(loreInside).length > 0 ? { ...rest, loreInside } : rest) as T;
}

export function setLoreInside<T extends { loreInside?: SpatialLoreInside }>(
  profile: T,
  locationId: string,
  entryId: string,
  inside: boolean,
): T {
  const others = flaggedEntryIds(profile.loreInside, locationId).filter((id) => id !== entryId);
  const { [locationId]: _previous, ...rest } = profile.loreInside ?? {};
  const entryIds = inside ? [...others, entryId] : others;
  return withLoreInside(profile, entryIds.length > 0 ? { ...rest, [locationId]: entryIds } : rest);
}

/** The places around this one, nearest first. A broken map with a parent loop ends where the loop closes. */
function placesAround(byId: ReadonlyMap<string, LoreLocation>, locationId: string): LoreLocation[] {
  const around: LoreLocation[] = [];
  const seen = new Set([locationId]);
  let parentId = byId.get(locationId)?.parentId ?? null;
  while (parentId && !seen.has(parentId)) {
    seen.add(parentId);
    const parent = byId.get(parentId);
    if (!parent) break;
    around.push(parent);
    parentId = parent.parentId;
  }
  return around;
}

export function createSpatialLoreResolver(definition: LoreMap, profile: LoreProfile) {
  const byId = new Map(definition.locations.map((location) => [location.id, location]));
  /** What this place gets from the places around it, without what it links itself. An archived place passes nothing on. */
  const inherited = (locationId: string): SpatialInheritedLore[] => {
    const location = byId.get(locationId);
    if (!location || !profile?.loreInside) return [];
    const seen = new Set(location.lorebookEntryIds);
    return placesAround(byId, locationId).flatMap((source) =>
      source.status !== "active"
        ? []
        : source.lorebookEntryIds.flatMap((entryId) => {
            if (seen.has(entryId) || !isLoreInside(profile, source.id, entryId)) return [];
            seen.add(entryId);
            return [{ entryId, fromLocationId: source.id }];
          }),
    );
  };
  return {
    inherited,
    /** Everything the narrator reads at this place: its own links, then the nearest inherited ones. */
    entryIds: (locationId: string): string[] => [
      ...(byId.get(locationId)?.lorebookEntryIds ?? []),
      ...inherited(locationId).map(({ entryId }) => entryId),
    ],
  };
}

/** Active places inside each place, at any depth. */
export function activePlacesInside(definition: LoreMap): Map<string, string[]> {
  const byId = new Map(definition.locations.map((location) => [location.id, location]));
  const inside = new Map<string, string[]>();
  for (const location of definition.locations) {
    if (location.status !== "active") continue;
    for (const { id } of placesAround(byId, location.id)) {
      const ids = inside.get(id);
      if (ids) ids.push(location.id);
      else inside.set(id, [location.id]);
    }
  }
  return inside;
}

export interface SpatialLoreTidyProposal {
  entryId: string;
  /** The place that keeps the one link. */
  locationId: string;
  /** Places inside it whose own link is no longer needed. */
  removedLocationIds: string[];
  /** Places that do not have the entry today and would get it. */
  gainedLocationIds: string[];
}

/**
 * Finds entries that are linked place by place although one "Everywhere inside" link would do. For each entry it takes the
 * place where that saves the most, counted as links removed minus places that would newly get the entry, then looks at
 * the rest of the map. No place ever loses an entry.
 */
export function findLoreTidyProposals(
  definition: SpatialContextDefinition,
  profile: LoreProfile,
): SpatialLoreTidyProposal[] {
  const resolver = createSpatialLoreResolver(definition, profile);
  const insideById = activePlacesInside(definition);
  const active = definition.locations.filter((location) => location.status === "active");
  const locationById = new Map(active.map((location) => [location.id, location]));
  const linkedBy = new Map(active.map((location) => [location.id, new Set(location.lorebookEntryIds)]));
  const reads = new Map(active.map((location) => [location.id, new Set(resolver.entryIds(location.id))]));
  const linkCount = new Map(active.map((location) => [location.id, location.lorebookEntryIds.length]));
  // Which places link an entry, how many read it, and which places are around a place. Big maps have thousands of each.
  const linkedPlaceIds = new Map<string, string[]>();
  for (const [id, entryIds] of linkedBy) {
    for (const entryId of entryIds) {
      const ids = linkedPlaceIds.get(entryId);
      if (ids) ids.push(id);
      else linkedPlaceIds.set(entryId, [id]);
    }
  }
  const readerCount = new Map<string, number>();
  for (const entryIds of reads.values()) {
    for (const entryId of entryIds) readerCount.set(entryId, (readerCount.get(entryId) ?? 0) + 1);
  }
  const aroundById = new Map<string, LoreLocation[]>();
  for (const { id } of active) {
    for (const placeId of insideById.get(id) ?? []) {
      const around = aroundById.get(placeId);
      if (around) around.push(locationById.get(id)!);
      else aroundById.set(placeId, [locationById.get(id)!]);
    }
  }
  const mapOrder = new Map(active.map((location, index) => [location.id, index]));
  const proposals: SpatialLoreTidyProposal[] = [];
  for (const [entryId, placeIds] of linkedPlaceIds) {
    // One link cannot be replaced by fewer.
    if (placeIds.length < 2) continue;
    // Only a place around a linked one can save a link, and not one with more places to fill than links to save.
    let candidates = Array.from(new Set(placeIds.flatMap((id) => aroundById.get(id) ?? [])))
      .filter(({ id }) => insideById.get(id)!.length + 1 < placeIds.length + readerCount.get(entryId)!)
      .sort((left, right) => mapOrder.get(left.id)! - mapOrder.get(right.id)!);
    while (candidates.length > 0) {
      let best: (SpatialLoreTidyProposal & { score: number; reach: number }) | null = null;
      for (const { id } of candidates) {
        const alreadyLinked = linkedBy.get(id)!.has(entryId);
        if (!alreadyLinked && linkCount.get(id)! >= SPATIAL_CONTEXT_LIMITS.maxLorebookEntryIdsPerLocation) continue;
        const inside = insideById.get(id)!;
        const removedLocationIds = inside.filter((placeId) => linkedBy.get(placeId)!.has(entryId));
        const gainedLocationIds = [id, ...inside].filter((placeId) => !reads.get(placeId)!.has(entryId));
        const score = removedLocationIds.length - gainedLocationIds.length;
        const savesLinks = removedLocationIds.length > (alreadyLinked ? 0 : 1);
        if (score <= 0 || !savesLinks) continue;
        // On a tie the smaller place wins: the link should not reach further than it has to.
        if (!best || score > best.score || (score === best.score && inside.length < best.reach)) {
          best = { entryId, locationId: id, removedLocationIds, gainedLocationIds, score, reach: inside.length };
        }
      }
      if (!best) break;
      const { score: _score, reach: _reach, ...proposal } = best;
      proposals.push(proposal);
      if (!linkedBy.get(proposal.locationId)!.has(entryId)) {
        linkCount.set(proposal.locationId, linkCount.get(proposal.locationId)! + 1);
      }
      const covered = new Set([proposal.locationId, ...insideById.get(proposal.locationId)!]);
      candidates = candidates.filter(
        ({ id }) => !covered.has(id) && !insideById.get(id)!.includes(proposal.locationId),
      );
    }
  }
  return proposals.sort((left, right) => right.removedLocationIds.length - left.removedLocationIds.length);
}

export function applyLoreTidyProposals<T extends { loreInside?: SpatialLoreInside }>(
  definition: SpatialContextDefinition,
  profile: T,
  proposals: readonly SpatialLoreTidyProposal[],
): { definition: SpatialContextDefinition; hierarchyProfile: T } {
  const added = new Map<string, string[]>();
  const removed = new Map<string, Set<string>>();
  let hierarchyProfile = profile;
  for (const { entryId, locationId, removedLocationIds } of proposals) {
    added.set(locationId, [...(added.get(locationId) ?? []), entryId]);
    for (const id of removedLocationIds) removed.set(id, (removed.get(id) ?? new Set()).add(entryId));
    hierarchyProfile = setLoreInside(hierarchyProfile, locationId, entryId, true);
  }
  const next = {
    ...definition,
    locations: definition.locations.map((location) => {
      const gone = removed.get(location.id);
      const extra = added.get(location.id);
      if (!gone && !extra) return location;
      const kept = location.lorebookEntryIds.filter((entryId) => !gone?.has(entryId));
      return { ...location, lorebookEntryIds: Array.from(new Set([...kept, ...(extra ?? [])])) };
    }),
  };
  return {
    definition: next,
    hierarchyProfile: withLoreInside(hierarchyProfile, pruneLoreInside(hierarchyProfile.loreInside, next)),
  };
}
