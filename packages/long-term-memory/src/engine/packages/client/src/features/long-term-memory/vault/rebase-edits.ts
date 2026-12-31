import type { LtmNote, LtmSection } from "../../../../../shared/src/features/agents/long-term-memory/schema.js";

/** What the writer and someone else both rewrote: saving replaces the other version of these parts. */
export type OverwrittenParts = { fields: Array<"title" | "subjects">; sections: string[] };

const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);

/** The keys whose value differs from `base`, a removed key included. */
function changedKeys<T extends object>(value: T, base: T): Array<keyof T> {
  return [...new Set([...Object.keys(value), ...Object.keys(base)])]
    .map((key) => key as keyof T)
    .filter((key) => !same(value[key], base[key]));
}

/** `theirs` without what I removed from `base` and with what I added to it. */
function mergeList<T>(mine: readonly T[], base: readonly T[], theirs: readonly T[]): T[] {
  const keys = (items: readonly T[]) => new Set(items.map((item) => JSON.stringify(item)));
  const mineKeys = keys(mine);
  const baseKeys = keys(base);
  const theirKeys = keys(theirs);
  return [
    ...theirs.filter((item) => mineKeys.has(JSON.stringify(item)) || !baseKeys.has(JSON.stringify(item))),
    ...mine.filter((item) => !baseKeys.has(JSON.stringify(item)) && !theirKeys.has(JSON.stringify(item))),
  ];
}

/**
 * Puts unsaved edits on a newer copy of the same memory. `mine` is the edited copy, `base` the stored copy the edits
 * started from and `theirs` the newest stored copy. What I did not change comes from `theirs`; without edits the
 * result is `theirs` itself, key order included, so the editor sees nothing unsaved.
 */
export function rebaseEdits(
  mine: LtmNote,
  base: LtmNote,
  theirs: LtmNote,
): { note: LtmNote; overwritten: OverwrittenParts; statusReplaced: boolean } {
  const note: LtmNote = { ...theirs };
  const overwritten: OverwrittenParts = { fields: [], sections: [] };
  const bothChanged = (left: unknown, right: unknown, original: unknown) =>
    !same(right, original) && !same(left, right);

  for (const key of ["title", "subjects", "scope", "modes"] as const) {
    if (same(mine[key], base[key])) continue;
    Object.assign(note, { [key]: mine[key] });
    if ((key === "title" || key === "subjects") && bothChanged(mine[key], theirs[key], base[key]))
      overwritten.fields.push(key);
  }
  // An archive or restore made elsewhere wins: an older copy must not undo it.
  if (same(theirs.status, base.status)) note.status = mine.status;
  // True when that dropped a status the writer had picked, so the editor can say so.
  const statusReplaced = !same(mine.status, base.status) && !same(mine.status, note.status);
  for (const key of ["tags", "keywords", "manualKeywords", "suppressedKeywords", "links", "conflicts"] as const) {
    if (same(mine[key], base[key])) continue;
    Object.assign(note, { [key]: mergeList<unknown>(mine[key] ?? [], base[key] ?? [], theirs[key] ?? []) });
  }

  const editedSections = changedKeys(mine.sections, base.sections);
  if (editedSections.length) {
    const sections: Record<string, LtmSection> = { ...theirs.sections };
    for (const key of editedSections) {
      const edited = mine.sections[key];
      const original = base.sections[key];
      const stored = theirs.sections[key];
      if (!edited) delete sections[key];
      else if (!original || !stored) sections[key] = edited;
      else {
        // Only the parts I changed: newer evidence and contributions of the same detail stay.
        const merged: LtmSection = { ...stored };
        for (const part of changedKeys(edited, original)) Object.assign(merged, { [part]: edited[part] });
        sections[key] = merged;
      }
      if (bothChanged(edited?.text, stored?.text, original?.text)) overwritten.sections.push(key);
    }
    note.sections = sections;
  }
  return { note, overwritten, statusReplaced };
}
