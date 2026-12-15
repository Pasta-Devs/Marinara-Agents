import {
  type LtmDraftSource,
  type LtmNote,
  type LtmSection,
  type LtmSectionContribution,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { uniqueStrings } from "../ltm-utils.js";

function contributionFields(section: LtmSection) {
  const { contributions: _contributions, ...fields } = section;
  return fields;
}

export function manualContribution(section: LtmSection): LtmSectionContribution {
  return { owner: "manual", ...contributionFields(section) };
}

export function sourceContribution(section: LtmSection, source: LtmDraftSource): LtmSectionContribution {
  if (!source.sourceNoteId || !source.sourceHash)
    throw new Error("Source-backed sections require source identity and hash.");
  return {
    owner: "source",
    sourceNoteId: source.sourceNoteId,
    sourceHash: source.sourceHash,
    ...contributionFields(section),
  };
}

export function sectionContributions(section: LtmSection) {
  return section.contributions?.length ? section.contributions : [manualContribution(section)];
}

const ABSORBED_PREFIX = "absorbed:";

/**
 * The evidence entry a "Tidy sections" rewrite keeps for each source piece it absorbed. Hash and id together, so a
 * piece whose text grew later is read again; only the same unchanged text is skipped.
 */
export function absorbedPieceEvidence(sourceNoteId: string, sourceHash: string) {
  return `${ABSORBED_PREFIX}${sourceNoteId}:${sourceHash}`;
}

export const isAbsorbedEvidence = (value: string) => value.startsWith(ABSORBED_PREFIX);

/**
 * The absorbed pieces recorded in a note's sections: in the manual sections a rewrite wrote, and in the kept sections
 * a removal-only cleanup left linked to their own pieces.
 */
export function absorbedPieces(note: Pick<LtmNote, "sections">) {
  return new Set(
    Object.values(note.sections).flatMap((section) =>
      sectionContributions(section).flatMap((contribution) => (contribution.evidence ?? []).filter(isAbsorbedEvidence)),
    ),
  );
}

/** Whether a tidied note already holds what this source piece's unchanged text says. */
export function absorbsSource(note: Pick<LtmNote, "sections">, source: LtmDraftSource) {
  return (
    Boolean(source.sourceHash) &&
    absorbedPieces(note).has(absorbedPieceEvidence(source.sourceNoteId, source.sourceHash!))
  );
}

export function renderSectionContributions(
  contributions: LtmSectionContribution[],
  additive: boolean,
): LtmSection | null {
  if (!contributions.length) return null;
  const groups = new Map<string, LtmSectionContribution[]>();
  for (const contribution of contributions) {
    const key =
      contribution.owner === "source"
        ? `source:${contribution.sourceNoteId}:${contribution.sourceHash}:${normalizedText(contribution.text)}`
        : `manual:${normalizedText(contribution.text)}`;
    groups.set(key, [...(groups.get(key) ?? []), contribution]);
  }
  const deduplicated = [...groups.values()].map((group) => {
    const latest = [...group].sort((left, right) => left.updatedAt.localeCompare(right.updatedAt)).at(-1)!;
    const evidence = uniqueStrings(group.flatMap((item) => item.evidence ?? [])).slice(0, 100);
    return { ...latest, ...(evidence.length ? { evidence } : {}) };
  });
  const manual = deduplicated.filter((contribution) => contribution.owner === "manual");
  const rendered = additive
    ? [...deduplicated.filter((contribution) => contribution.owner === "source"), ...manual]
    : manual.length
      ? [manual.at(-1)!]
      : [deduplicated.at(-1)!];
  const latest = [...rendered].sort((left, right) => left.updatedAt.localeCompare(right.updatedAt)).at(-1)!;
  let text = "";
  if (additive) {
    const seen = new Set<string>();
    const lines: string[] = [];
    for (const contribution of rendered)
      for (const line of contribution.text.split(/\n{2,}|\r?\n/)) {
        const trimmed = line.trim();
        const normalized = trimmed.toLocaleLowerCase().replace(/\s+/g, " ");
        if (!normalized || seen.has(normalized)) continue;
        seen.add(normalized);
        lines.push(trimmed);
      }
    text = lines.join("\n\n");
  } else text = latest.text.trim();
  const salience = rendered.flatMap((item) => item.salience ?? []).sort((a, b) => b - a)[0];
  const confidence = rendered.flatMap((item) => item.confidence ?? []).sort((a, b) => b - a)[0];
  const importance = (["critical", "major", "moderate", "minor"] as const).find((value) =>
    rendered.some((item) => item.importance === value),
  );
  const evidence = uniqueStrings(deduplicated.flatMap((item) => item.evidence ?? [])).slice(0, 100);
  return {
    text,
    updatedAt: latest.updatedAt,
    ...(salience !== undefined ? { salience } : {}),
    ...(confidence !== undefined ? { confidence } : {}),
    ...(importance ? { importance } : {}),
    ...(latest.dimensions ? { dimensions: latest.dimensions } : {}),
    ...(latest.dimensionChanges ? { dimensionChanges: latest.dimensionChanges } : {}),
    ...(evidence.length ? { evidence } : {}),
    contributions: deduplicated,
  };
}

function normalizedText(text: string) {
  return text.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}
