import type { LtmLink } from "./schema.js";

export function uniqueStrings(values: Array<string | null | undefined>): string[] {
  return Array.from(new Set(values.map((value) => value?.trim()).filter((value): value is string => Boolean(value))));
}

export function uniqueLinks<T extends Pick<LtmLink, "target" | "relation"> & { aspect?: string }>(links: T[]): T[] {
  const seen = new Set<string>();
  return links.filter((link) => {
    const key = `${link.target}\0${link.relation}\0${link.aspect ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function tokenize(text: string, minLength = 4): Set<string> {
  const tokens =
    text
      .toLowerCase()
      .match(/[a-z0-9]+/g)
      ?.filter((token) => token.length >= minLength)
      .slice(0, 500) ?? [];
  return new Set(tokens);
}

export function jaccardSimilarity(setA: Set<string>, setB: Set<string>): number {
  if (setA.size === 0 && setB.size === 0) return 1;
  if (setA.size === 0 || setB.size === 0) return 0;
  let shared = 0;
  for (const token of setA) {
    if (setB.has(token)) shared++;
  }
  return shared / (setA.size + setB.size - shared);
}

/**
 * Whether a conflict's field names this section; the Vault, the review and Tidy sections share the match. The key must
 * stand as a whole word of the field ("facts", "sections.facts.text"), so a conflict on "facts" does not also name a
 * "fact" section.
 */
export function ltmConflictMatchesSection(field: string, sectionKey: string) {
  if (!sectionKey) return false;
  const isWordCharacter = (character: string | undefined) =>
    character !== undefined && /[\p{L}\p{N}_]/u.test(character);
  for (let from = field.indexOf(sectionKey); from !== -1; from = field.indexOf(sectionKey, from + 1)) {
    if (!isWordCharacter(field[from - 1]) && !isWordCharacter(field[from + sectionKey.length])) return true;
  }
  return false;
}
