import { createHash } from "node:crypto";
import {
  isLtmSourceLikeNote,
  type LtmNote,
  type LtmNoteType,
  type LtmScope,
  type LtmStatus,
  type LtmImportance,
  type LtmMode,
  type LtmRelationshipDimensionChanges,
  type LtmRelationshipDimensions,
  type LtmMemoryChunk,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { formatStoryTimeForPrompt, resolveStoryTime, type LtmStoryDayCounts } from "../persistence/story-time.js";
import { buildStopWordSet, extractNoteKeywords } from "./keyword-extract.js";

// Issue #1295: bump when the chunk representation changes in a way that must
// invalidate stored recall indexes (here, keyword extraction and BM25
// tokenization). The value is folded into every chunk sourceHash, so existing
// vaults rebuild once through the normal locked freshness check. Issue #1438
// bumped it for one-syllable name aliases in BM25, and issue #2396 for the
// story date on timeline chunks. Issue #2604 bumped it when a note stopped
// being padded to 30 keywords from its own text.
export const CURRENT_LTM_CHUNK_FORMAT_VERSION = 8;

export interface ChunkLtmNotesOptions {
  includeSourceNotes?: boolean;
  sourceNotesOnly?: boolean;
  /**
   * Effective stop words that filter generated keywords. The caller passes the
   * custom list only while the "filter generated" setting is enabled; the
   * built-in list is always applied inside extraction. Manual keywords are
   * never filtered by the custom list.
   */
  stopWords?: readonly string[];
}

const LEGACY_LABEL_SUFFIX_PATTERN = /\n{2,}\[note:[^\n]*\]\s*$/;
const INLINE_EVIDENCE_LABEL_PATTERN = /\s*\[evidence:[^\]\n]*\]/g;

export function cleanLongTermMemoryChunkText(text: string) {
  return text.trim().replace(LEGACY_LABEL_SUFFIX_PATTERN, "").replace(INLINE_EVIDENCE_LABEL_PATTERN, "").trim();
}

export function stableJsonHash(value: unknown) {
  return createHash("sha256").update(stableStringify(value)).digest("hex");
}

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }

  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(",")}}`;
}

export function isLtmSourceSummaryNote(note: Pick<LtmNote, "type" | "tags">) {
  return isLtmSourceLikeNote(note);
}

// storyDate: a timeline event's story date for its recall bullet. It is part of the chunk hash, so a changed date or
// jump on a piece re-dates the timeline chunks after it on the next freshness check.
export function chunkNoteSections(
  note: LtmNote,
  extraStopWords?: ReadonlySet<string>,
  storyDate?: string,
): LtmMemoryChunk[] {
  const keywords = extractNoteKeywords(note, extraStopWords);
  const dated = storyDate ? { storyDate } : {};
  if (note.type === "tone") {
    const profileText = note.sections.profile?.text ? cleanLongTermMemoryChunkText(note.sections.profile.text) : "";
    const obsText = note.sections.observations?.text
      ? cleanLongTermMemoryChunkText(note.sections.observations.text)
      : "";
    const combined = [profileText, obsText].filter(Boolean).join("\n\n");
    const section = note.sections.profile ?? note.sections.observations;
    if (!section || !combined) return [];
    return [
      {
        id: `${note.id}::profile`,
        noteId: note.id,
        title: note.title?.trim() || undefined,
        sectionKey: "profile",
        text: combined,
        noteType: note.type,
        status: note.status,
        modes: [...note.modes].sort((a, b) => a.localeCompare(b)),
        scope: note.scope,
        tags: [...note.tags].sort((a, b) => a.localeCompare(b)),
        keywords,
        salience: Math.max(note.sections.profile?.salience ?? 0, note.sections.observations?.salience ?? 0),
        confidence: Math.max(note.sections.profile?.confidence ?? 0, note.sections.observations?.confidence ?? 0),
        importance: note.sections.profile?.importance ?? note.sections.observations?.importance,
        dimensions: section.dimensions,
        dimensionChanges: section.dimensionChanges,
        updatedAt: note.sections.profile?.updatedAt ?? note.sections.observations?.updatedAt ?? "",
        ...dated,
        sourceHash: stableJsonHash({
          noteId: note.id,
          title: note.title?.trim() || undefined,
          noteType: note.type,
          status: note.status,
          modes: note.modes,
          scope: note.scope,
          tags: note.tags,
          keywords,
          chunkFormatVersion: CURRENT_LTM_CHUNK_FORMAT_VERSION,
          ...dated,
          sectionKey: "profile",
          section,
        }),
      },
    ];
  }

  return Object.entries(note.sections)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([sectionKey, section]) => {
      const text = cleanLongTermMemoryChunkText(section.text);
      return {
        id: `${note.id}::${sectionKey}`,
        noteId: note.id,
        title: note.title?.trim() || undefined,
        sectionKey,
        text,
        noteType: note.type,
        status: note.status,
        modes: [...note.modes].sort((a, b) => a.localeCompare(b)),
        scope: note.scope,
        tags: [...note.tags].sort((a, b) => a.localeCompare(b)),
        keywords,
        salience: section.salience,
        confidence: section.confidence,
        importance: section.importance,
        dimensions: section.dimensions,
        dimensionChanges: section.dimensionChanges,
        updatedAt: section.updatedAt,
        ...dated,
        sourceHash: stableJsonHash({
          noteId: note.id,
          title: note.title?.trim() || undefined,
          noteType: note.type,
          status: note.status,
          modes: note.modes,
          scope: note.scope,
          tags: note.tags,
          keywords,
          chunkFormatVersion: CURRENT_LTM_CHUNK_FORMAT_VERSION,
          ...dated,
          sectionKey,
          section,
        }),
      };
    });
}

// `notes` must hold the vault's chat pieces too, filtered out below, so timeline events can be dated from them.
export function chunkNotes(notes: LtmNote[], options: ChunkLtmNotesOptions = {}) {
  const extraStopWords = buildStopWordSet(options.stopWords);
  const notesById = new Map(notes.map((note) => [note.id, note]));
  const counts: LtmStoryDayCounts = new Map();
  return notes
    .slice()
    .filter((note) => {
      const isSource = isLtmSourceSummaryNote(note);
      if (options.sourceNotesOnly) return isSource;
      return options.includeSourceNotes === true || !isSource;
    })
    .sort((a, b) => a.id.localeCompare(b.id))
    .flatMap((note) =>
      chunkNoteSections(
        note,
        extraStopWords,
        note.type === "timeline_event"
          ? formatStoryTimeForPrompt(resolveStoryTime(note, notesById, counts))
          : undefined,
      ),
    );
}
