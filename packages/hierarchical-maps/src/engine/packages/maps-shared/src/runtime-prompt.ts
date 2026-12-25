import {
  SPATIAL_CONTEXT_LIMITS,
  buildSpatialLocationIndex,
  resolveSpatialBreadcrumb,
  resolveSpatialDestinations,
  type ResolvedOwnerSpatialProjection,
  type ResolvedSpatialTravel,
  type SpatialContextDefinition,
  type SpatialTravelPromptSummary,
} from "@marinara-engine/shared";
import { createSpatialLoreResolver } from "./lore-inside.js";
import {
  defaultSpatialTurnPromptTemplates,
  renderSpatialTurnPromptTemplate,
  type SpatialHierarchyProfile,
} from "./maps-model.js";

const MAX_PROMPT_BREADCRUMB_NODES = 20;
const MAX_PROMPT_KNOWN_LOCATIONS = 100;

type KnownSpatialLocation = { id: string; path: string; name?: string; parentId?: string | null };

type ResolvedOwnerSpatialProjectionWithKnownLocationLimit = Omit<ResolvedOwnerSpatialProjection, "knownLocations"> & {
  knownLocations?: KnownSpatialLocation[];
  omittedKnownLocationCount?: number;
};

function boundedText(value: string | undefined, maximumLength: number): string {
  return (value ?? "").trim().slice(0, maximumLength);
}

function escapeXmlText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;");
}

/**
 * Lists each place under the one that contains it, so parent names are not repeated on every line. A place whose
 * parent is not listed starts at the top level with its full path.
 */
function formatKnownLocationTree(locations: KnownSpatialLocation[]): string[] {
  const listedIds = new Set(locations.map(({ id }) => id));
  const childrenByParentId = new Map<string, KnownSpatialLocation[]>();
  const roots: KnownSpatialLocation[] = [];
  for (const location of locations) {
    if (location.parentId && listedIds.has(location.parentId)) {
      const siblings = childrenByParentId.get(location.parentId);
      if (siblings) siblings.push(location);
      else childrenByParentId.set(location.parentId, [location]);
    } else {
      roots.push(location);
    }
  }
  const lines: string[] = [];
  const visitedIds = new Set<string>();
  // A cyclic parent chain has no root, so the second pass over every location picks its members up.
  for (const start of [...roots, ...locations]) {
    const stack = [{ location: start, depth: 0 }];
    while (stack.length) {
      const { location, depth } = stack.pop()!;
      if (visitedIds.has(location.id)) continue;
      visitedIds.add(location.id);
      const text = depth > 0 ? (location.name ?? location.path) : location.path;
      lines.push(`${"  ".repeat(depth)}- ${escapeXmlText(text)} [${escapeXmlText(location.id)}]`);
      const children = childrenByParentId.get(location.id) ?? [];
      for (let index = children.length - 1; index >= 0; index -= 1) {
        stack.push({ location: children[index]!, depth: depth + 1 });
      }
    }
  }
  return lines;
}

export function buildOwnerSpatialProjection(
  chatId: string,
  definition: SpatialContextDefinition | null,
  currentLocationId: string | null,
  acceptedTravel?: ResolvedSpatialTravel | null,
  hierarchyProfile?: Pick<SpatialHierarchyProfile, "loreInside"> | null,
): ResolvedOwnerSpatialProjectionWithKnownLocationLimit | null {
  if (!definition?.enabled || !currentLocationId) return null;

  const current = buildSpatialLocationIndex(definition).get(currentLocationId);
  if (!current) return null;

  const allDestinations = resolveSpatialDestinations(definition, currentLocationId);
  const destinations = allDestinations.slice(0, SPATIAL_CONTEXT_LIMITS.maxPromptDestinations);
  const allKnownLocations = definition.locations.filter((location) => location.status === "active");
  const knownLocations = allKnownLocations.slice(0, MAX_PROMPT_KNOWN_LOCATIONS).map((location) => ({
    id: location.id,
    name: boundedText(location.name, SPATIAL_CONTEXT_LIMITS.maxNameLength),
    parentId: location.parentId,
    path: resolveSpatialBreadcrumb(definition, location.id)
      .slice(-MAX_PROMPT_BREADCRUMB_NODES)
      .map(({ name }) => boundedText(name, SPATIAL_CONTEXT_LIMITS.maxNameLength))
      .join(" > "),
  }));
  const travelSummary: SpatialTravelPromptSummary | undefined = acceptedTravel
    ? (() => {
        const byId = buildSpatialLocationIndex(definition);
        const nameFor = (locationId: string): string =>
          boundedText(byId.get(locationId)?.name ?? locationId, SPATIAL_CONTEXT_LIMITS.maxNameLength);
        return {
          mode: acceptedTravel.mode,
          fromLocationName: nameFor(acceptedTravel.fromLocationId),
          acceptedLocationName: nameFor(
            acceptedTravel.mode === "step_by_step"
              ? (acceptedTravel.routeLocationIds[0] ?? acceptedTravel.targetLocationId)
              : acceptedTravel.targetLocationId,
          ),
          targetLocationName: nameFor(acceptedTravel.targetLocationId),
          routeLocationNames: acceptedTravel.routeLocationIds
            .slice(0, SPATIAL_CONTEXT_LIMITS.maxRouteLocations)
            .map(nameFor),
          remainingLocationNames: acceptedTravel.remainingLocationIds
            .slice(0, SPATIAL_CONTEXT_LIMITS.maxRouteLocations)
            .map(nameFor),
        };
      })()
    : undefined;
  return {
    kind: "owner",
    chatId,
    ownerMode: definition.ownerMode,
    definitionRevision: definition.revision,
    currentLocationId,
    breadcrumb: resolveSpatialBreadcrumb(definition, currentLocationId)
      .slice(-MAX_PROMPT_BREADCRUMB_NODES)
      .map(({ id, name }) => ({
        id,
        name: boundedText(name, SPATIAL_CONTEXT_LIMITS.maxNameLength),
      })),
    description: boundedText(current.description, SPATIAL_CONTEXT_LIMITS.maxDescriptionLength),
    modelMemory: current.modelMemory
      ? boundedText(current.modelMemory, SPATIAL_CONTEXT_LIMITS.maxModelMemoryLength) || null
      : null,
    referenceImageId: current.referenceImageId?.trim() || null,
    useReferenceImage: current.useReferenceImage === true,
    destinations,
    knownLocations,
    omittedKnownLocationCount: Math.max(0, allKnownLocations.length - knownLocations.length),
    lorebookEntryIds: createSpatialLoreResolver(definition, hierarchyProfile).entryIds(currentLocationId),
    omittedDestinationCount: Math.max(0, allDestinations.length - destinations.length),
    ...(acceptedTravel ? { travel: acceptedTravel } : {}),
    ...(travelSummary ? { travelSummary } : {}),
  };
}

export function formatOwnerSpatialBreadcrumb(projection: ResolvedOwnerSpatialProjection): string {
  return projection.breadcrumb.map(({ name }) => name).join(" > ");
}

type ResolvedOwnerSpatialProjectionWithTemplate = ResolvedOwnerSpatialProjection & {
  turnPromptTemplate?: string;
};

export function formatOwnerSpatialPrompt(projection: ResolvedOwnerSpatialProjection, template?: string): string {
  const breadcrumb = escapeXmlText(formatOwnerSpatialBreadcrumb(projection));
  const description = projection.description
    ? escapeXmlText(projection.description)
    : "(No public description is set.)";
  const destinationLines = projection.destinations.length
    ? projection.destinations.map((destination) => {
        const label = destination.label ? ` — ${escapeXmlText(destination.label)}` : "";
        return `- ${escapeXmlText(destination.name)} [${escapeXmlText(destination.id)}]${label}`;
      })
    : ["- None"];
  if (projection.omittedDestinationCount > 0) {
    destinationLines.push(`- ${projection.omittedDestinationCount} additional destinations omitted.`);
  }
  const { knownLocations, omittedKnownLocationCount = 0 } =
    projection as ResolvedOwnerSpatialProjectionWithKnownLocationLimit;
  const knownLocationLines = knownLocations?.length ? formatKnownLocationTree(knownLocations) : ["- None"];
  if (omittedKnownLocationCount > 0) {
    knownLocationLines.push(`- ${omittedKnownLocationCount} additional known locations omitted.`);
  }
  const knownLocationIndex = [
    "Known map locations (indented under the place that contains them; exact IDs in brackets):",
    ...knownLocationLines,
    "",
  ].join("\n");
  const travelFacts =
    projection.travel && projection.travelSummary
      ? [
          `<movement_this_turn mode="${projection.travel.mode}">`,
          `From: ${escapeXmlText(projection.travelSummary.fromLocationName)}`,
          `Accepted destination: ${escapeXmlText(projection.travelSummary.acceptedLocationName)}`,
          `Target: ${escapeXmlText(projection.travelSummary.targetLocationName)}`,
          `Validated route: ${projection.travelSummary.routeLocationNames.map(escapeXmlText).join(" > ")}`,
          `Remaining route: ${projection.travelSummary.remainingLocationNames.length ? projection.travelSummary.remainingLocationNames.map(escapeXmlText).join(" > ") : "None"}`,
          `Complete: ${projection.travel.complete ? "yes" : "no"}`,
          "Movement is already canonical for this turn. Do not emit another location change or topology mutation.",
          "</movement_this_turn>",
          "",
        ].join("\n")
      : "";
  const userLedTransitionInstruction =
    'Use the latest user message as the authority for map changes. Treat direct present-tense or imperative movement by the focal party, such as “We go to the Kitchen” or “We follow her into the outdoor section,” as establishing arrival for this turn. When that user-led arrival matches a known map location, append [spatial_move: destination_id="exact_id"] as the final line, even when it was reached through a newly revealed or secret route; the application records that direct route. When the user explicitly establishes discovery or arrival at a significant named, durable, revisitable place that has no known match, such as “We discover a hidden room,” append [spatial_discover: name="Place Name" relation="enter" description="Short orientation"] as the final line. For a newly discovered neighboring or travel-connected place, use relation="link" and include direction="outgoing", direction="incoming", or direction="both" relative to the current location; a link discovery without direction is invalid. A known but unreachable location is not discovery and must not create a link. The visible response may narrate the consequence, but your own narration alone never authorizes either command. Do not emit either command for future intentions, failed or unfinished travel, mentions, NPC-only movement, imagined places, temporary camps, hallways, vehicles, or other transient scene details. These commands are hidden from the user and validated by the application.';
  const authorityInstruction =
    projection.ownerMode === "game"
      ? `${knownLocationIndex}Treat this as the authoritative world location for the GM and party. A legacy Game map, when present, is only local/tactical detail inside this location. Keep the current location unless the latest user message establishes a change. ${userLedTransitionInstruction}`
      : `${knownLocationIndex}Treat this as the authoritative location for the focal scene. Keep the current location unless the latest user message establishes a change. ${userLedTransitionInstruction}`;
  const defaults = defaultSpatialTurnPromptTemplates();
  const selectedTemplate =
    template ??
    (projection as ResolvedOwnerSpatialProjectionWithTemplate).turnPromptTemplate ??
    defaults[projection.ownerMode];
  const body = renderSpatialTurnPromptTemplate(selectedTemplate, {
    ownerMode: projection.ownerMode,
    currentPath: breadcrumb,
    currentLocationId: escapeXmlText(projection.currentLocationId),
    visibleLocationContext: description,
    privateModelContextBlock: projection.modelMemory
      ? `Private model context:\n${escapeXmlText(projection.modelMemory)}\n\n`
      : "",
    availableDestinations: destinationLines.join("\n"),
    authorityInstruction,
  }).trim();
  return [
    `<spatial_context mode="${projection.ownerMode}" authority="application">`,
    travelFacts,
    body,
    "</spatial_context>",
  ].join("\n");
}
