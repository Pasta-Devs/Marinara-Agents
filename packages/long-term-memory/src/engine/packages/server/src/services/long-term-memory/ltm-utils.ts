export { uniqueStrings } from "../../../../shared/src/features/agents/long-term-memory/utils.js";

export function nowIso(): string {
  return new Date().toISOString();
}

export function normalizeSubjectName(value: string) {
  return value
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}0-9]+/gu, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/_+/g, "_")
    .replace(/[^a-z0-9_]/gu, (letter) => `u${letter.codePointAt(0)!.toString(16)}`)
    .slice(0, 120)
    .replace(/_+$/g, "");
}

export function safeSnippet(text: string | undefined) {
  const value = text?.replace(/\s+/g, " ").trim() ?? "";
  if (!value || value.length < 12) return undefined;
  return value.length > 280 ? `${value.slice(0, 277).trim()}...` : value;
}

export function countBy<T extends string>(values: T[]): Record<string, number> {
  return values.reduce<Record<string, number>>((counts, value) => {
    counts[value] = (counts[value] ?? 0) + 1;
    return counts;
  }, {});
}

export function isEnoent(err: unknown): boolean {
  return (err as NodeJS.ErrnoException).code === "ENOENT";
}

export type LooseRecord = Record<string, unknown>;

export function record(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as LooseRecord) : undefined;
}

export function records(value: unknown): LooseRecord[] {
  return Array.isArray(value) ? (value.map(record).filter(Boolean) as LooseRecord[]) : [];
}
