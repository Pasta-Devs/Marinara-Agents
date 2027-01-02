// Otome Hearth: what happens once between a love interest and the protagonist, kept for good
// The romantic firsts and the wedding (S/prompts.ts ROMANTIC_FIRSTS) and their children (#3227). A chapter's summary
// reports them (S/memory/memory.ts), and S/story/catch-up.ts those of the chapters read before summaries did. Each is
// kept in the love interest's state, which every prompt about them carries (betweenYou), and dated on the Love Timeline,
// which the calendar shows every year.
import type { Child, LiId, RunState } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { ROMANTIC_FIRSTS } from "../prompts.js";
import {
  CHILDREN_MAX,
  CHILD_NAME_MAX,
  FIRST_SENTENCE_MAX,
  STATE_LIMITS,
  clipText,
  keepTimeline,
} from "../schemas/state.js";
import { namesClash } from "../story/side-cast.js";

type Who = { id: LiId; name: string };
export type FirstField = (typeof ROMANTIC_FIRSTS)[number][0];

/** `state` with `text` on the Love Timeline at `at`, or as it is when nothing says when it happened (`at` null). */
const dated = (state: RunState, at: string | null, li: LiId, kind: string, text: string): RunState =>
  at
    ? {
        ...state,
        timeline: keepTimeline([...state.timeline, { at, li, kind, text: clipText(text, STATE_LIMITS.text) }]),
      }
    : state;

/** `state` with a first of `who` kept as `sentence`, set once: one recorded already is never overwritten. */
export function keepFirst(state: RunState, who: Who, field: FirstField, sentence: string, at: string | null): RunState {
  const current = state.lis[who.id];
  const text = sentence.trim().slice(0, FIRST_SENTENCE_MAX);
  if (!current || current[field] || !text) return state;
  const [, , kind, label] = ROMANTIC_FIRSTS.find(([name]) => name === field)!;
  const firsts = at ? { ...current.firsts, [kind.slice("first-".length)]: at } : current.firsts;
  const next = { ...state, lis: { ...state.lis, [who.id]: { ...current, [field]: text, firsts } } };
  return dated(next, at, who.id, kind, `${label} with ${who.name}`);
}

/** `state` with a child of `who` and the protagonist kept, once by name ("Mila" and "Mila Moreno" are one). */
export function keepChild(state: RunState, who: Who, child: Child, at: string | null): RunState {
  const current = state.lis[who.id];
  const name = child.name.replace(/\s+/g, " ").trim();
  const children = current?.children ?? [];
  if (!current || !name || name.length > CHILD_NAME_MAX || children.length >= CHILDREN_MAX) return state;
  if (children.some((entry) => namesClash(entry.name, name))) return state;
  const entry: Child = { name, line: child.line.trim().slice(0, FIRST_SENTENCE_MAX) };
  const next = { ...state, lis: { ...state.lis, [who.id]: { ...current, children: [...children, entry] } } };
  return dated(next, at, who.id, `child-${children.length + 1}`, `${name} joined you and ${who.name}`);
}
