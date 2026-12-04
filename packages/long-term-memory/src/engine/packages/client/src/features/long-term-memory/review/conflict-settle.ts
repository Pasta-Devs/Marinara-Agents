import type {
  LtmConflict,
  LtmDraftMutation,
  LtmNote,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { conflictMatchesSection } from "../display-labels";

export type ConflictChoice = "existing" | "proposed" | "settled";

const sameConflict = (left: LtmConflict, right: LtmConflict) => JSON.stringify(left) === JSON.stringify(right);

const settleIn = (list: readonly LtmConflict[], conflict: LtmConflict, existing: string): LtmConflict[] =>
  list.map((candidate) =>
    sameConflict(candidate, conflict) ? { ...candidate, existing, resolution: "user_decided" as const } : candidate,
  );

const sectionKeysFor = (conflict: LtmConflict, sections: Record<string, unknown> | undefined) =>
  Object.keys(sections ?? {}).filter((key) => conflictMatchesSection(conflict.field, key));

/**
 * Where a conflict lives and which sections its field names. A conflict carried by the proposed note is matched
 * against that note's sections; one stored on the saved memory against the saved sections.
 */
export function locateConflict(conflict: LtmConflict, mutation: LtmDraftMutation, stored: LtmNote | undefined) {
  const inStored = Boolean(stored?.conflicts?.some((candidate) => sameConflict(candidate, conflict)));
  const inMutation =
    mutation.kind === "create_note" &&
    Boolean(mutation.note.conflicts?.some((candidate) => sameConflict(candidate, conflict)));
  return {
    inStored,
    inMutation,
    storedKeys: inStored ? sectionKeysFor(conflict, stored?.sections) : [],
    mutationKeys: mutation.kind === "create_note" && inMutation ? sectionKeysFor(conflict, mutation.note.sections) : [],
  };
}

// ponytail: mirrors the server's `isAdditiveLtmSection` (drafts/draft-projector.ts); the client cannot import server
// code. If the two drift, a label says "Use new text" where Add merges, or the reverse; move the rule into shared/.
const isAdditiveSection = (note: Pick<LtmNote, "type" | "tags">, key: string) => {
  if (note.tags.includes("anchor")) return false;
  if (note.type === "timeline_event") return true;
  if (note.type === "character") return !["items", "progression"].includes(key);
  if (note.type === "relationship" && key === "history") return true;
  if (note.type === "world") return true;
  if (note.type === "tone" && key === "observations") return true;
  return key === "anchors";
};

/**
 * Whether Add, after "Use new text" on a conflict the proposed note carries, would still keep the saved text: the
 * server merges a note into a saved memory rather than replacing it (`renderSectionContributions`), so an additive
 * section ends as the saved text plus the new text, and a non-additive section keeps a user-owned saved text (a section
 * with no contributions is one). Used to say "Add new text" where "Use new text" would overstate what Add does.
 */
export function addKeepsSavedText(conflict: LtmConflict, mutation: LtmDraftMutation, stored: LtmNote | undefined) {
  if (!stored) return false;
  const { inMutation, mutationKeys } = locateConflict(conflict, mutation, stored);
  return (
    inMutation &&
    mutationKeys.some((key) => {
      const saved = stored.sections[key];
      return (
        saved &&
        (isAdditiveSection(stored, key) ||
          !saved.contributions?.length ||
          saved.contributions.some((contribution) => contribution.owner === "manual"))
      );
    })
  );
}

/**
 * The text a settled conflict records as kept, or null when the choice only marked it settled. On a conflict stored on
 * the saved memory, keeping the existing text records the saved section's current text, as the Vault's button does.
 */
export function keptConflictText(conflict: LtmConflict, choice: ConflictChoice, stored?: LtmNote) {
  if (choice === "settled") return null;
  if (choice === "proposed") return conflict.proposed;
  const key = stored ? sectionKeysFor(conflict, stored.sections)[0] : undefined;
  return (key ? stored?.sections[key]?.text : undefined) ?? conflict.existing;
}

/**
 * The body of the PATCH that settles a conflict stored on the saved memory, as the Vault editor saves it. Using the new
 * text writes it into the matched section (the whole section, with its text and `updatedAt` changed); keeping the
 * existing text leaves the sections alone and records the section's current text, as the Vault's button does.
 */
export function storedConflictPatch(stored: LtmNote, conflict: LtmConflict, choice: ConflictChoice, now: string) {
  const keys = sectionKeysFor(conflict, stored.sections);
  const existing = keptConflictText(conflict, choice, stored) ?? conflict.existing;
  return {
    conflicts: settleIn(stored.conflicts ?? [], conflict, existing),
    ...(choice === "proposed" && keys.length
      ? {
          sections: Object.fromEntries(
            keys.map((key) => [key, { ...stored.sections[key], text: conflict.proposed, updatedAt: now }]),
          ),
        }
      : {}),
  };
}

/**
 * The proposed note with its conflict settled. Keeping the existing text takes the matched section out of the note, so
 * Add leaves the saved section alone (the server merges only the sections a note carries). A matched section the saved
 * note lacks, or a note left with no section, carries the saved text instead, so the kept text is not dropped.
 */
export function settleMutationConflict(
  mutation: LtmDraftMutation,
  conflict: LtmConflict,
  choice: ConflictChoice,
  stored?: LtmNote,
): LtmDraftMutation {
  if (mutation.kind !== "create_note") return mutation;
  const matched = sectionKeysFor(conflict, mutation.note.sections);
  let sections = mutation.note.sections;
  if (choice === "existing" && matched.length) {
    // Only a section the saved note holds can be left alone; any other matched section carries the saved text, which
    // is the saved section's text now when it holds one, and the text the conflict recorded when it does not.
    const withSavedText = (key: string, section: (typeof sections)[string]) => ({
      ...section,
      text: stored?.sections[key]?.text ?? conflict.existing,
    });
    const left = Object.entries(sections).filter(([key]) => !matched.includes(key) || !stored?.sections[key]);
    sections = Object.fromEntries(
      (left.length ? left : Object.entries(sections)).map(([key, section]) => [
        key,
        matched.includes(key) ? withSavedText(key, section) : section,
      ]),
    );
  }
  return {
    ...mutation,
    note: {
      ...mutation.note,
      sections,
      conflicts: settleIn(
        mutation.note.conflicts ?? [],
        conflict,
        keptConflictText(conflict, choice, stored) ?? conflict.existing,
      ),
    },
  };
}
