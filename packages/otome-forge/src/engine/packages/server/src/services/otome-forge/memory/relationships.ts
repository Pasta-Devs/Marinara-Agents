// The journal reads the relationship lines kept on finished chapters. Unlike the rolling planner ledger they
// survive long stories, even for saves from before the journal. Save only player edits on the revision-checked
// run state. A blank correction hides one automatic entry. These private notes never change a chapter or rewards.
import { z } from "zod";
import type {
  Chapter,
  RelationshipMemory,
  RelationshipMemoryEdit,
  RunState,
} from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { dateCast } from "../../../../../client/src/features/otome-forge/shared/dates.js";
import { soundsMedical } from "../../../../../client/src/features/otome-forge/shared/home.js";
import { RELATIONSHIP_MEMORY_MAX } from "../../../../../client/src/features/otome-forge/shared/memory.js";
import type { NotebookEntry } from "../../../../../client/src/features/otome-forge/shared/read-me.js";
import { GIFT_PROMPT_NAMES } from "../../../../../client/src/features/otome-forge/shared/shop.js";
import { OtomeForgeError } from "../http.js";
import { isChapterKey, isLiId, token } from "../ids.js";

const liId = z.string().refine(isLiId);
const memoryId = z.string().min(1).max(170);
const memoryText = z.string().trim().max(RELATIONSHIP_MEMORY_MAX);

export const RelationshipEdit = z.union([
  z.object({
    li: liId,
    id: memoryId.optional(),
    text: memoryText.min(1),
    pinned: z.boolean(),
    remove: z.never().optional(),
  }),
  z.object({
    li: liId,
    id: memoryId,
    remove: z.literal(true),
    text: z.never().optional(),
    pinned: z.never().optional(),
  }),
]);

// Only the server assigns an id or source. Titles and numbers always come from the original chapter.
export const SavedRelationshipEdit = z
  .object({
    li: liId,
    id: memoryId,
    text: memoryText,
    pinned: z.boolean(),
    source: z.string().refine(isChapterKey).optional(),
  })
  .refine((row) =>
    row.source
      ? row.id.startsWith(`${row.source}:${row.li}:`)
      : !!row.text && (/^note-[a-z0-9]{16}$/u.test(row.id) || row.id.startsWith(`saved:${row.li}:`)),
  );

export const JournalSetting = z.object({ text: memoryText, pinned: z.boolean() }).optional();

// A full journal refuses new entries rather than discarding earlier corrections.
export const EDITS_PER_LI = 500;

// Only the notebook's automatic rotation calls this. Each live pin reserves one journal slot.
// A player deleting the entry by hand removes the pin with it, without leaving a second copy.
export function keepExpiringPins(state: RunState, li: string, expired: NotebookEntry[]) {
  const saved = state.relationshipEdits ?? [];
  const pins = expired.flatMap((entry) =>
    entry.journal?.pinned && entry.journal.text ? [{ id: `saved:${li}:${entry.id}`, li, ...entry.journal }] : [],
  );
  if (!pins.length) return state;
  const room = Math.max(0, EDITS_PER_LI - saved.filter((row) => row.li === li).length);
  return { ...state, relationshipEdits: [...saved, ...pins.slice(0, room)] };
}

type Finished = readonly { chapter: Chapter }[];

// Count backwards so the same line has the same id in the rolling planner ledger even if the oldest entries
// have fallen off. A planner can supply more than one line for the same person in a single chapter.
function lineIds() {
  const counts = new Map<string, number>();
  return (key: string, li: string) => {
    const prefix = `${key}:${li}:`;
    const n = (counts.get(prefix) ?? 0) + 1;
    counts.set(prefix, n);
    return prefix + n;
  };
}

/** Suppress a corrected or hidden line in legacy prompts. Never put a private correction into a public ledger. */
export function relationshipLines(state: RunState) {
  const rows = state.ledgers.relationship;
  if (!state.relationshipEdits?.length) return rows;
  const edits = new Map(state.relationshipEdits.map((edit) => [edit.id, edit]));
  const id = lineIds();
  return [...rows]
    .reverse()
    .filter((row) => {
      const edit = edits.get(id(row.key, row.li));
      return !edit || edit.text === row.line;
    })
    .reverse();
}

/** Private to each row's LI. Pinned first, then the player's latest changes, then the newest chapters. */
export function relationshipMemories(state: RunState, chapters: Finished, forRecall = false): RelationshipMemory[] {
  const facts = new Map<string, RelationshipMemory>();
  const promises = new Map<string, RunState["ledgers"]["promises"]>();
  for (const row of state.ledgers.promises) {
    if (row.status !== "open" || row.journal?.text === "") continue;
    const pending = promises.get(row.key) ?? [];
    pending.push(row);
    promises.set(row.key, pending);
  }
  const nextId = lineIds();
  for (const { chapter } of [...chapters].reverse()) {
    const { key, kind } = chapter;
    if (
      !state.chapters[key]?.completed ||
      chapter.prestige ||
      chapter.hisSide ||
      chapter.friendStory ||
      kind === "prologue"
    )
      continue;

    const add = (li: string, id: string, text: string, promise?: RunState["ledgers"]["promises"][number]) => {
      if (!Object.hasOwn(state.lis, li) || !text.trim()) return;
      facts.set(id, {
        id,
        li,
        text: text.trim(),
        pinned: promise?.journal?.pinned ?? false,
        ...(promise ? { kind: "promise" as const } : {}),
        source: key,
        sourceTitle: chapter.title,
        ...(kind !== "main" || chapter.number == null ? {} : { sourceNumber: chapter.number }),
      });
    };

    const owner = chapter.li ?? chapter.lead;
    const participants = kind === "date" && chapter.date ? dateCast(chapter.date) : [owner];
    const present = (li: string) =>
      kind === "main" ? chapter.nodes.some((node) => node.cast.includes(li)) : participants.includes(li);
    for (const promise of promises.get(key) ?? []) {
      if (present(promise.li)) add(promise.li, "promise:" + promise.id, promise.journal?.text ?? promise.line, promise);
    }
    for (const { li, line } of [...chapter.ledger.relationship].reverse()) {
      const id = nextId(key, li);
      if (present(li)) add(li, id, line);
    }
    const gift = chapter.date?.gift ?? chapter.gift;
    if (gift) {
      for (const li of participants) {
        add(
          li,
          `${key}:${li}:gift`,
          `The protagonist gave ${GIFT_PROMPT_NAMES[gift]} ${chapter.date ? "on the date" : "as a birthday gift"}.`,
        );
      }
    }
  }

  const rows: RelationshipMemory[] = [];
  for (const edit of [...(state.relationshipEdits ?? [])].reverse()) {
    if (!edit.source) {
      rows.push(forRecall && edit.id.startsWith("saved:") ? { ...edit, kind: "preference" } : edit);
      continue;
    }
    const original = facts.get(edit.id);
    if (!original || original.li !== edit.li) continue;
    facts.delete(edit.id);
    if (edit.text) rows.push({ ...original, text: edit.text, pinned: edit.pinned });
  }
  // Unedited Read Me entries already have a place in knowsAboutYou or notebookMemories. Only a pin or
  // correction moves one into the journal's share of recall. Never turn a rejected guess into a fact.
  for (const [li, person] of Object.entries(state.lis)) {
    for (const entry of [...person.known].reverse()) {
      if (forRecall && !entry.journal) continue;
      const text = entry.journal?.text ?? preferenceOf(entry);
      if (text)
        rows.push({
          id: `readme:${li}:${entry.id}`,
          li,
          text,
          pinned: entry.journal?.pinned ?? false,
          kind: "preference",
        });
    }
  }
  for (const row of facts.values()) rows.push(row);
  return rows.sort((a, b) => Number(b.pinned) - Number(a.pinned));
}

const preferenceOf = (entry: NotebookEntry) =>
  entry.words?.trim() || (entry.verdict === "right" ? entry.text.trim() : "");

export function editRelationship(state: RunState, chapters: Finished, change: RelationshipMemoryEdit): RunState {
  // The epilogue may have finished between route admission and this revision's write.
  if (state.ended) throw new OtomeForgeError(409, "This story has ended. It still opens to look at.", "locked");
  const { li, id } = change;
  if (!state.lis[li]) throw new OtomeForgeError(404, "No such love interest.", "not-found");
  const original = id ? relationshipMemories(state, chapters).find((row) => row.id === id && row.li === li) : undefined;
  if (id && !original) throw new OtomeForgeError(404, "No such relationship memory.", "not-found");
  // Keep the journal change on its live source. When a notebook entry goes away or a promise closes,
  // no independent copy can revive it. The game still uses its own original verdict and promise status.
  const corrected = "remove" in change ? { text: "", pinned: false } : { text: change.text, pinned: change.pinned };
  const edits = (state.relationshipEdits ?? []).filter((row) => row.id !== id || row.li !== li);
  const usesSlot =
    original?.kind === "preference"
      ? corrected.pinned && !original.pinned
      : !original?.kind && (original?.source || !("remove" in change));
  const reserved = state.lis[li].known.filter((entry) => entry.journal?.pinned).length;
  if (usesSlot && edits.filter((row) => row.li === li).length + reserved >= EDITS_PER_LI) {
    throw new OtomeForgeError(409, "This journal is full. Remove one of your notes to make room.", "capacity");
  }
  if (original?.kind === "preference") {
    const person = state.lis[li];
    const known = person.known.map((entry) => {
      if (`readme:${li}:${entry.id}` !== id) return entry;
      const { journal: _old, ...base } = entry;
      if (corrected.text === preferenceOf(entry) && !corrected.pinned) return base;
      if (soundsMedical(corrected.text))
        throw new OtomeForgeError(400, "The notebook keeps nothing about health or medicine.", "bad-request");
      return { ...base, journal: corrected };
    });
    return { ...state, lis: { ...state.lis, [li]: { ...person, known } } };
  }
  if (original?.kind === "promise") {
    const promises = state.ledgers.promises.map((row) => {
      if ("promise:" + row.id !== id || row.li !== li) return row;
      const { journal: _old, ...base } = row;
      return corrected.text === row.line && !corrected.pinned ? base : { ...base, journal: corrected };
    });
    return { ...state, ledgers: { ...state.ledgers, promises } };
  }
  const source = original?.source;
  if (!("remove" in change) || source) {
    edits.push({
      id: id ?? `note-${token(16)}`,
      li,
      ...(source ? { source } : {}),
      ...corrected,
    });
  }
  return { ...state, relationshipEdits: edits };
}
