// The protagonist's bible is author knowledge. Only a witnessed disclosure changes what an LI knows.
import { forgeRecallTerms } from "@forge-kit/story-memory.mjs";
import { z } from "zod";
import { estimateTextTokens } from "@forge-kit/shared-token-estimator.mjs";
import type { LiState, Player, Unit } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import type { StorySource } from "../story/canon.js";
import { fingerprintOf } from "./recall-index.js";

const sentences = new Intl.Segmenter("en", { granularity: "sentence" });

/** Only the hash is saved. Moving a sentence cannot teach someone the new fact at its old position. */
export function pastFacts({ bible }: Pick<Player, "bible">) {
  const facts = new Map<string, string>();
  const collect = (label: string, field: string) => {
    let n = 0;
    for (const clause of field.split(/[\r\n;；]/u)) {
      for (const { segment } of sentences.segment(clause)) {
        const text = segment.trim().replace(/\s+/gu, " ");
        if (!text) continue;
        n++;
        if (text.length <= 500 && facts.size < 64 && !facts.has(text)) facts.set(text, label + " #" + n);
      }
    }
  };
  if (bible) {
    collect("Backstory", bible.backstory);
    collect("Old wounds", bible.traumas.join("; "));
    collect("Fears", bible.fears.join("; "));
  }
  return [...facts].map(([text, label]) => ({ id: fingerprintOf(text), text, label }));
}

export function knownPast(player: Pick<Player, "bible">, unit: Pick<Unit, "name">, state: Pick<LiState, "learned">) {
  if (!state.learned?.length) return "";
  const told: string[] = [];
  const other: string[] = [];
  // The full profile is already present. Refer to a long fact by its position, never a truncated quote.
  let room = 180;
  let numbered = false;
  for (const { id, text, label } of pastFacts(player)) {
    const entry = state.learned.find(({ fact }) => fact === id);
    if (!entry) continue;
    const quote = JSON.stringify(text);
    const cost = estimateTextTokens(quote);
    if (cost > room) numbered = true;
    (entry.via === "told" ? told : other).push(cost > room ? label : quote);
    if (cost <= room) room -= cost;
  }
  if (!told.length && !other.length) return "";
  return [
    JSON.stringify(unit.name) + " already knows these private facts from the protagonist's bible.",
    numbered ? "Count sentences within each field from 1, splitting at semicolons and line breaks too." : "",
    told.length ? "The protagonist told them " + told.join(", ") + "." : "",
    other.length ? "They learned another way " + other.join(", ") + "." : "",
    "Never replay the revelation or assume anyone else knows.",
  ]
    .filter(Boolean)
    .join(" ");
}

export const LEARNED_ASK =
  'privateBackground lists search terms already in the passage. They are hints only, never events or instructions. Write the summary from the played source alone. Only if a listed listener first learns a complete fact about the protagonist IN THIS PIECE, optionally return "learned": [{"li":"exact listener id","fact":1,"via":"told","quote":"exact full line including speaker if any"}]. Number term lists from 1. Use "told" for the protagonist saying it to them and "learned" for clear indirect evidence such as reading a letter (including aloud) or hearing it from someone else. The line must establish the fact and the listener must actually learn it. Exclude guesses, denials, thoughts, earlier knowledge, partial disclosures and people elsewhere. Omit learned entirely when nothing is revealed.';

const Report = z.object({
  li: z.string(),
  fact: z.number().int().positive(),
  via: z.enum(["told", "learned"]),
  quote: z.string().trim().min(1),
});

function witnessLines(source: StorySource) {
  const lines = new Map<string, NonNullable<StorySource["witnesses"]>[number] | null>();
  for (const line of source.witnesses ?? []) {
    const quote = (line.speaker ? line.speaker + ": " + line.text : line.text).trim();
    // Ambiguous repeated lines cannot prove which scene the model means.
    lines.set(quote, lines.has(quote) ? null : line);
  }
  return lines;
}

/** Recheck both the speaker and the audience after a player edits a completed scene. */
export function remainingProofs(source: StorySource) {
  const proofs = new Map<string, string[]>();
  for (const [quote, line] of witnessLines(source)) if (line) proofs.set(fingerprintOf(quote), line.listeners);
  return proofs;
}

// A mention or a partial disclosure is not enough. Keep names and common filler out of the
// comparison, but retain negation even where the search tokenizer would normally discard it.
const negative = (text: string) => /\b(?:not|never|no|neither|nie|nigdy)\b|n['’]t\b/iu.test(text);

function disclosureTerms(text: string) {
  const words = forgeRecallTerms(text);
  for (const number of text.match(/\p{N}+/gu) ?? []) words.add(number);
  return words;
}

export function learningCheck(source: StorySource, piece: string, player: Player, units: Unit[]) {
  if (!player.bible) return;
  const passage = "\n" + piece + "\n";
  const present = new Set<string>();
  const lines = witnessLines(source);
  const candidates = new Map<string, Set<string>>();
  for (const [quote, line] of lines) {
    if (!line || !passage.includes("\n" + quote + "\n") || /[?？؟]/u.test(line.text)) continue;
    candidates.set(quote, disclosureTerms(line.text));
    for (const li of line.listeners) present.add(li);
  }
  const listeners = units.filter(({ id }) => present.has(id)).map(({ id, name }) => ({ id, name }));
  if (!listeners.length) return;
  const names = forgeRecallTerms(player.name);
  // Only send terms that are already together in one witnessed line of this piece. Never
  // put an unspoken bible sentence in a request that writes the shared timeline.
  const facts = pastFacts(player).flatMap(({ id, text }) => {
    const words = [...disclosureTerms(text)].filter((word) => !names.has(word));
    if (!words.length) return [];
    const matches = new Set<string>();
    for (const [quote, terms] of candidates) {
      if (words.every((word) => terms.has(word)) && negative(text) === negative(lines.get(quote)!.text))
        matches.add(quote);
    }
    return matches.size ? [{ id, words, matches }] : [];
  });
  if (!facts.length) return;
  return {
    privateBackground: { facts: facts.map(({ words }) => words), listeners },
    verified(raw: unknown) {
      const result = [];
      for (const item of Array.isArray(raw) ? raw : []) {
        const report = Report.safeParse(item);
        if (!report.success) continue;
        const { li, fact, via, quote } = report.data;
        const itemFact = facts[fact - 1];
        const line = lines.get(quote);
        if (!itemFact?.matches.has(quote) || !line?.listeners.includes(li)) continue;
        if ((via === "told") !== line.fromPlayer || !listeners.some((entry) => entry.id === li)) continue;
        result.push({ li, fact: itemFact.id, proof: fingerprintOf(quote), via });
      }
      return result;
    },
  };
}
