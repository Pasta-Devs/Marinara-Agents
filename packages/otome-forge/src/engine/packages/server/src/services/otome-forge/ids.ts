// ──────────────────────────────────────────────
// Otome Forge: document ids
// ──────────────────────────────────────────────
// `capability_documents.id` is one primary key shared by every package, and Gacha Forge already stores an unprefixed
// `index`. Every Otome id therefore starts with `otome-forge:`; the store refuses any other id. A run's documents are
// `${runId}:<kind>:...`, so the kit modules that build ids as `${runId}:unit:` keep the prefix on their own.
import { randomInt } from "node:crypto";

export const OTOME_FORGE_PACKAGE_ID = "otome-forge";
export const ID_PREFIX = `${OTOME_FORGE_PACKAGE_ID}:`;
export const INDEX_ID = `${ID_PREFIX}index`;
/** The `{id, kind, name}` mutateDoc creates the index with. */
export const INDEX_TARGET = { id: INDEX_ID, kind: "index", name: "Otome Forge" };

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
const RUN_KEY = /^r-[0-9a-z]{1,12}-[0-9a-z]{6}$/;
const LI_ID = /^li-([a-z0-9]+(?:-[a-z0-9]+)*)-[0-9a-z]{4}$/;
const SLUG_MAX = 16;

function token(length: number): string {
  let value = "";
  for (let index = 0; index < length; index += 1) value += ALPHABET[randomInt(ALPHABET.length)];
  return value;
}

/** True for a document id this package may read or write. */
export function isOtomeId(id: unknown): id is string {
  return typeof id === "string" && id.length > ID_PREFIX.length && id.startsWith(ID_PREFIX);
}

/** `r-<Date.now base36>-<6 [a-z0-9]>`: the run key the routes take as `:run`. */
export function newRunKey(now = Date.now()): string {
  return `r-${Math.max(0, Math.trunc(now)).toString(36)}-${token(6)}`;
}

export function isRunKey(value: unknown): value is string {
  return typeof value === "string" && RUN_KEY.test(value);
}

/** The run id R that prefixes every document of the run. Throws on anything but a run key. */
export function runIdOf(runKey: string): string {
  if (!isRunKey(runKey)) throw new RangeError(`Not an Otome Hearth run key: ${JSON.stringify(runKey).slice(0, 40)}`);
  return `${ID_PREFIX}${runKey}`;
}

/** Lower-case ASCII letters and digits joined by single hyphens, at most 16 characters; "x" when nothing is left. */
export function nameSlug(name: string): string {
  const slug = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SLUG_MAX)
    .replace(/-+$/, "");
  return slug || "x";
}

/** `li-<name slug ≤16>-<4 [a-z0-9]>`, different from every id in `taken` (two LIs may share a name). */
export function newLiId(name: string, taken: Iterable<string> = []): string {
  const used = new Set(taken);
  const slug = nameSlug(name);
  for (;;) {
    const id = `li-${slug}-${token(4)}`;
    if (!used.has(id)) return id;
  }
}

export function isLiId(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const slug = LI_ID.exec(value)?.[1];
  return slug !== undefined && slug.length <= SLUG_MAX;
}

// ── A run's documents (M1). Kinds: "world", "player", "unit", "state". ──

/** `${R}:world`: premise, mystery, web, content, images, connections and forge steps. */
export const worldId = (runId: string) => `${runId}:world`;
/** `${R}:player`: the protagonist. */
export const playerId = (runId: string) => `${runId}:player`;
/** `${R}:unit:${li}`: a love interest and his bible (the id shape the kit modules build). */
export const unitId = (runId: string, li: string) => `${runId}:unit:${li}`;
/** `${R}:state`: Starlight and each LI's points and stage. */
export const stateId = (runId: string) => `${runId}:state`;

// ── The story (M2a). Kinds: "chapter", "beat", "memory", and "arc" (#1980) and "growth" (#2689). ──

/**
 * `prologue`, `main-<n>`, `route-<li>-<stage>`, `repair-<li>-<n>`, `story-<itemId>`, `prestige-<li>-<n>` (#2025),
 * `side-<li>-<arc>` (#2155, his side of a story arc; arc 0 before the first, at most ARCS_MAX, which its route checks) or
 * `date-<n>`.
 */
const CHAPTER_KEY =
  /^(?:prologue|main-[1-9]\d{0,5}|route-li-[a-z0-9-]{3,40}-[1-6]|repair-li-[a-z0-9-]{3,40}-[1-9]\d{0,5}|story-[a-z0-9-]{1,60}|prestige-li-[a-z0-9-]{3,40}-[1-9]\d{0,5}|side-li-[a-z0-9-]{3,40}-(?:0|[1-9]\d?)|date-[1-9]\d{0,5})$/;

export function isChapterKey(value: unknown): value is string {
  return typeof value === "string" && CHAPTER_KEY.test(value);
}

export const mainChapterKey = (number: number) => `main-${number}`;
/** The prologue's chapter key (S/story/prologue.ts). */
export const PROLOGUE_KEY = "prologue";
/** The main chapter's number, or null for any other key. */
export function mainChapterNumber(key: string): number | null {
  const match = /^main-(\d+)$/.exec(key);
  return match ? Number(match[1]) : null;
}
/**
 * The love interest whose own chapter `key` is (`route-<li>-<stage>`, `repair-<li>-<n>`, `prestige-<li>-<n>`), or null
 * for any other key.
 */
export function chapterOwner(key: string): string | null {
  return /^(?:route|repair|prestige)-(li-[a-z0-9-]+)-\d+$/.exec(key)?.[1] ?? null;
}
/** `prestige-<li>-<n>` (#2025): his n-th extra story, unlocked by prestige (S/items/prestige.ts). */
export const prestigeKey = (li: string, n: number) => `prestige-${li}-${n}`;

/** `${R}:chapter:${key}`: a chapter's plan. */
export const chapterId = (runId: string, key: string) => `${runId}:chapter:${key}`;
/** `${R}:beat:${key}:${i}`: one written node of that chapter. */
export const beatId = (runId: string, key: string, i: number) => `${runId}:beat:${key}:${i}`;
/** `${R}:arc:${n}`: one story arc's long-term plan (S/schemas/story-arc.ts). */
export const arcId = (runId: string, n: number) => `${runId}:arc:${n}`;
/**
 * `${R}:growth:${n}` (#2689, kind "growth"): what story arc n changed in the cast's bibles, with each changed field as
 * it was before (S/story/growth.ts). Never read by a prompt.
 */
export const growthId = (runId: string, n: number) => `${runId}:growth:${n}`;
/** `${R}:memory`: the kit's story memory (summaries, overview, recall records). */
export const memoryId = (runId: string) => `${runId}:memory`;

// ── Home and phone (M3). Kinds: "note", "chat", and "goodnight" (#2587). ──

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** "YYYY-MM-DD", as the kit's forgeDayKey gives it. */
export function isDayKey(value: unknown): value is string {
  return typeof value === "string" && DAY_KEY.test(value);
}

/** `${R}:note:${dayKey}:${li}`: a love interest's message of the day for one local day (never a care note). */
export const noteId = (runId: string, dayKey: string, li: string) => `${runId}:note:${dayKey}:${li}`;
/** `${R}:chat:${li}`: a love interest's private phone thread (the shape the kit's forgeChatHistoryPage reads). */
export const chatId = (runId: string, li: string) => `${runId}:chat:${li}`;
/**
 * `${R}:goodnight:${dayKey}:${li}` (#2587, kind "goodnight"): a love interest's goodnight for one local day
 * (S/home/goodnight.ts). Never read by a story prompt: only his later goodnights see its gist.
 */
export const goodnightId = (runId: string, dayKey: string, li: string) => `${runId}:goodnight:${dayKey}:${li}`;

// ── Wish (M4). Kinds: "banner", "item". Keys and item ids come from SH/wish.ts (bannerKey, itemIdOf). ──

/** `${R}:banner:${kind}-${rotation}`: a banner and the ids of its items. */
export const bannerId = (runId: string, key: string) => `${runId}:banner:${key}`;
/** `${R}:item:${itemId}`: a Memory, a look or a Snapshot. */
export const itemId = (runId: string, item: string) => `${runId}:item:${item}`;
/** `story-<itemId>`: the chapter key of an item's Character Story, Moment or first-wear beat. */
export const itemStoryKey = (item: string) => `story-${item}`;
export const isItemStoryKey = (key: string) => key.startsWith("story-");

/**
 * `${R}:quiz` (#2174): the personality quiz's generated statements, each love interest's scores and the player's
 * answers (S/minigames/quiz.ts). Never read by a prompt.
 */
export const quizId = (runId: string) => `${runId}:quiz`;

/**
 * `${R}:recall` (0.19.0): the long-term recall index, each timeline chapter's summary as vectors (S/memory/recall-index.ts).
 * Never read by a prompt.
 */
export const recallId = (runId: string) => `${runId}:recall`;

/**
 * `${R}:sides` (0.20.0): the side characters who spoke in the scenes read so far, each one's chapters, Engine card, look
 * and sprite (S/schemas/side-cast.ts, S/story/side-cast.ts). Never read by a prompt.
 */
export const sideCastId = (runId: string) => `${runId}:sides`;

/** Every kind a run's documents have. Deleting a run removes each; a milestone that adds a kind adds it here. */
export const RUN_DOC_KINDS = [
  "world",
  "player",
  "unit",
  "state",
  "chapter",
  "arc",
  "beat",
  "memory",
  "note",
  "chat",
  "banner",
  "item",
  "readhim",
  "readme",
  "photo",
  "tarot",
  "deck",
  "quiz",
  "recall",
  "sides",
  "goodnight",
  "growth",
] as const;
export type RunDocKind = (typeof RUN_DOC_KINDS)[number];
/** The `{id, kind, name}` mutateDoc creates a run document with. */
export const runDocTarget = (kind: RunDocKind, id: string) => ({ id, kind, name: `Otome Forge ${kind}` });
