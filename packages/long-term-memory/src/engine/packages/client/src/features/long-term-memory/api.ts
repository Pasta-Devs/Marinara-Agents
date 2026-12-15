import type { QueryClient, QueryKey } from "@tanstack/react-query";
import type {
  LtmGlobalSettings,
  LtmInteropPreviewResponse,
  LtmLastInjectionResponse,
  LtmLorebookPreviewResponse,
  LtmScope,
  LtmSourceDerivedMemoriesResponse,
  LtmSourceDetailsRequest,
  LtmSourceDetailsResponse,
  LtmSourceVisibilityRequest,
  LtmSourceVisibilityResponse,
  LtmStatusResponse,
  LtmStoryTimelineEntry,
} from "../../../../shared/src/features/agents/long-term-memory/schema.js";
import type { ScopeTargets } from "./scope-targets";
import type {
  LtmChatMemoriesMode,
  LtmChatReadFrom,
} from "../../../../shared/src/features/agents/long-term-memory/runtime-settings.js";

/** GET /chat-memories/:chatId. `reading` and `hidden` are absent on a server older than the activity card. */
export type LtmChatMemoriesResponse = {
  chatMemories: LtmChatMemoriesMode | null;
  /** What background import reads in this chat; absent on a server older than the option. */
  readFrom?: LtmChatReadFrom;
  /** This chat's own choice, null when it follows the global default; absent on a server older than the global default. */
  readFromOverride?: LtmChatReadFrom | null;
  /** Where background import saves this chat's new memories; null when they stay in this chat. Absent on an older server. */
  destinationScope?: LtmScope | null;
  /** A background read of this chat's messages is running. */
  reading?: boolean;
  /** The latest messages an import hid in this chat: 1-based first and last position, and when. */
  hidden?: { from: number; to: number; at: string } | null;
};

export function mergeSourcePreviewPages(pages: LtmInteropPreviewResponse[] | undefined) {
  const last = pages?.at(-1);
  if (!last) return undefined;
  const samples = [
    ...new Map(pages!.flatMap((page) => page.samples).map((sample) => [sample.sourceId, sample])).values(),
  ];
  const importedCount = samples.filter((sample) => sample.status !== "pending").length;
  // Only an unfiltered first page reports outdated notes.
  return {
    ...last,
    samples,
    scanned: samples.length,
    importedCount,
    draftable: samples.length - importedCount,
    outdated: pages![0]!.outdated,
  };
}

export function mergeLorebookPreviewPages(pages: LtmLorebookPreviewResponse[] | undefined) {
  const last = pages?.at(-1);
  if (!last) return undefined;
  const merged = new Map<string, LtmLorebookPreviewResponse["books"][number]>();
  for (const page of pages!)
    for (const book of page.books) {
      const entries = new Map((merged.get(book.id)?.entries ?? []).map((entry) => [entry.id, entry]));
      for (const entry of book.entries) {
        const candidates = [
          ...new Map(
            [...(entries.get(entry.id)?.candidates ?? []), ...entry.candidates].map((candidate) => [
              candidate.sourceId,
              candidate,
            ]),
          ).values(),
        ];
        entries.set(entry.id, { ...entry, candidates, candidateCount: candidates.length });
      }
      const values = [...entries.values()];
      const candidates = values.flatMap((entry) => entry.candidates);
      const imported = candidates.filter((candidate) => candidate.status === "imported").length;
      merged.set(book.id, {
        ...book,
        entries: values,
        counts: {
          entries: values.length,
          candidates: candidates.length,
          imported,
          pending: candidates.length - imported,
        },
      });
    }
  const books = [...merged.values()];
  const counts = books.reduce(
    (sum, book) => ({
      books: sum.books + 1,
      entries: sum.entries + book.counts.entries,
      candidates: sum.candidates + book.counts.candidates,
      imported: sum.imported + book.counts.imported,
      pending: sum.pending + book.counts.pending,
    }),
    { books: 0, entries: 0, candidates: 0, imported: 0, pending: 0 },
  );
  return { ...last, books, counts, outdated: pages![0]!.outdated };
}

const CSRF_HEADER = "x-marinara-csrf";
const CSRF_HEADER_VALUE = "1";
const ADMIN_SECRET_STORAGE_KEY = "marinara_admin_secret";
export const MAX_NOTE_IDS_PER_REQUEST = 100;

export const API_ROOT = "/api/long-term-memory";

export const queryKeys = {
  root: ["long-term-memory"] as const,
  status: ["long-term-memory", "status"] as const,
  settings: ["long-term-memory", "settings"] as const,
  chatDefaults: ["long-term-memory", "chat-defaults"] as const,
  extractionSettings: ["long-term-memory", "extraction-settings"] as const,
  notes: ["long-term-memory", "notes"] as const,
  review: ["long-term-memory", "draft-review"] as const,
  pendingDrafts: ["long-term-memory", "pending-drafts"] as const,
  rejectedSuggestions: ["long-term-memory", "rejected-suggestions"] as const,
  savedIdentityChoices: ["long-term-memory", "saved-identity-choices"] as const,
  integrity: ["long-term-memory", "integrity"] as const,
  identityRepair: ["long-term-memory", "identity-repair"] as const,
  preview: ["long-term-memory", "import-preview"] as const,
  lorebookPreview: ["long-term-memory", "lorebook-import-preview"] as const,
  activity: ["long-term-memory", "activity"] as const,
  scopeTargetsRoot: ["long-term-memory", "scope-targets"] as const,
  localCharactersRoot: ["long-term-memory", "local-characters"] as const,
  lastInjectionRoot: ["long-term-memory", "last-injection"] as const,
  packageReaders: ["long-term-memory", "package-readers"] as const,
  installedPackages: ["long-term-memory", "installed-packages"] as const,
  scopeTargets: (chatId: string | null | undefined) => ["long-term-memory", "scope-targets", chatId] as const,
  localCharacters: (chatId: string | null | undefined) => ["long-term-memory", "local-characters", chatId] as const,
  lastInjection: (chatId: string | null | undefined) => ["long-term-memory", "last-injection", chatId] as const,
  chatMemories: (chatId: string | null | undefined) => ["long-term-memory", "chat-memories", chatId] as const,
  // Under `notes`, so every memory change refreshes the count Chat Settings shows.
  branchMemories: (chatId: string | null | undefined) =>
    ["long-term-memory", "notes", "branch-memories", chatId] as const,
  branchHiddenTail: (chatId: string | null | undefined) => ["long-term-memory", "branch-hidden-tail", chatId] as const,
  handHiddenMessages: (chatId: string | null | undefined) =>
    ["long-term-memory", "hand-hidden-messages", chatId] as const,
  // Under the list's key, so refreshing the list also drops the whole texts read for "Show full text".
  handHiddenMessagesFull: (chatId: string | null | undefined, firstMessageId: string) =>
    ["long-term-memory", "hand-hidden-messages", chatId, "full", firstMessageId] as const,
  // Under `notes`, so every memory change (a save, a Find story dates apply) refreshes the date a memory shows.
  storyDate: (noteId: string) => ["long-term-memory", "notes", "story-date", noteId] as const,
  // Under `notes` too: a typed or found story date moves a memory on the timeline. `filter` is the notes list's query string.
  storyTimeline: (filter = "") => ["long-term-memory", "notes", "story-timeline", filter] as const,
} as const;

/** The memories a chat recalls from the other branches of its conversation, grouped by the branch they are saved to. */
export type LtmBranchMemories = { branches: Array<{ chatId: string; name: string; noteIds: string[] }> };

export const branchMemoriesPath = (chatId: string) => `/branch-memories/${encodeURIComponent(chatId)}`;

/** The latest messages a branch copied hidden by hand from its parent. */
export const branchHiddenTailPath = (chatId: string) => `/branch-hidden-tail/${encodeURIComponent(chatId)}`;

/** The runs of messages the user hid from the AI by hand in a chat. */
export const handHiddenMessagesPath = (chatId: string) => `/hand-hidden-messages/${encodeURIComponent(chatId)}`;

/** The same, for the one run that starts at this message, each message whole. */
export const handHiddenMessagesFullPath = (chatId: string, firstMessageId: string) =>
  `${handHiddenMessagesPath(chatId)}?full=${encodeURIComponent(firstMessageId)}`;

export const ltmScopeTargetsKey = (chatId: string | null | undefined) =>
  [...queryKeys.scopeTargets(chatId), "all-chats"] as const;

/** GET /notes/story-timeline: every memory's story position (text, chat, message order) in one request. */
export const storyTimelineQueryOptions = (filter = "") => ({
  queryKey: queryKeys.storyTimeline(filter),
  queryFn: () => request<LtmStoryTimelineEntry[]>(`/notes/story-timeline${filter ? `?${filter}` : ""}`),
});

/** One definition per shared query, so every screen reads and invalidates the same cache entry. */
export const settingsQueryOptions = {
  queryKey: queryKeys.settings,
  // The flag is false on an Engine that cannot hide chat messages.
  queryFn: () => request<LtmGlobalSettings & { hideImportedMessagesAvailable?: boolean }>("/settings"),
};

export const scopeTargetsQueryOptions = (chatId: string | null | undefined) => ({
  queryKey: ltmScopeTargetsKey(chatId),
  staleTime: 30_000,
  queryFn: () =>
    request<ScopeTargets>(
      `/scope-targets?includeAllChats=true${chatId ? `&chatId=${encodeURIComponent(chatId)}` : ""}`,
    ),
});

/** What the last reply in a chat used; the chat's memory panel and the Vault's Graph read the same cached answer. */
export const lastInjectionQueryOptions = (chatId: string | null | undefined) => ({
  enabled: Boolean(chatId),
  queryKey: queryKeys.lastInjection(chatId),
  queryFn: () => request<LtmLastInjectionResponse>(`/last-injection/${encodeURIComponent(chatId!)}`),
});

/** This chat's memories mode, a read in progress and the latest hide; shared by Chat Settings and the chat surface. */
export const chatMemoriesQueryOptions = (chatId: string | null | undefined) => ({
  enabled: Boolean(chatId),
  queryKey: queryKeys.chatMemories(chatId),
  queryFn: () => request<LtmChatMemoriesResponse>(`/chat-memories/${encodeURIComponent(chatId!)}`),
});

let indexWaitingSince: number | null = null;

/**
 * The shell's /status query. An add or an apply schedules the index rebuild 1 to 10 s later, so while the index is
 * dirty or building the status is polled and the "Recall may miss memories" banner clears by itself, with no Reindex.
 * Quick for a minute, then slow: an index left dirty after a restart rebuilds on the next recall, so the banner may stay.
 */
export const statusQueryOptions = {
  queryKey: queryKeys.status,
  queryFn: () => request<LtmStatusResponse>("/status"),
  refetchInterval: (query: { state: { data?: LtmStatusResponse | undefined } }) => {
    const indexes = query.state.data?.indexes;
    const waiting =
      indexes !== undefined &&
      (indexes.rebuildState === "building" || (indexes.dirty && indexes.rebuildState !== "failed"));
    if (!waiting) {
      indexWaitingSince = null;
      return false;
    }
    indexWaitingSince ??= Date.now();
    return Date.now() - indexWaitingSince < 60_000 ? 1_500 : 15_000;
  },
};

export const derivedNotesQueryOptions = (sourceNoteId: string) => ({
  queryKey: [...queryKeys.notes, "source-derived", sourceNoteId] as const,
  queryFn: () => request<LtmSourceDerivedMemoriesResponse>(`/notes/${encodeURIComponent(sourceNoteId)}/derived`),
});

function getAdminSecretHeader(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const secret = window.localStorage.getItem(ADMIN_SECRET_STORAGE_KEY)?.trim();
    return secret ? { "X-Admin-Secret": secret } : {};
  } catch {
    return {};
  }
}

export function requestRaw(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  for (const [name, value] of Object.entries(getAdminSecretHeader())) {
    headers.set(name, value);
  }
  // The Engine accepts its admin cookie only with this header, on GET too.
  headers.set(CSRF_HEADER, CSRF_HEADER_VALUE);
  return fetch(`${API_ROOT}${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });
}

// Errors that carry no text meant for the user: an HTTP status line, or a detail raised by the client itself.
// `errorMessage` shows the caller's localized fallback for them instead of the raw text.
export function withoutUserMessage<T extends Error>(error: T): T {
  return Object.assign(error, { noUserMessage: true });
}

export function errorMessage(error: unknown, fallback: string) {
  if (!(error instanceof Error) || !error.message) return fallback;
  return (error as { noUserMessage?: boolean }).noUserMessage ? fallback : error.message;
}

// The error for an unsuccessful response, for `request` and for callers that read the raw `Response` themselves.
export async function failedResponseError(response: Response): Promise<Error> {
  const payload = (await response.json().catch(() => null)) as {
    error?: unknown;
    code?: unknown;
  } | null;
  const serverMessage = typeof payload?.error === "string" ? payload.error : "";
  const error = new Error(serverMessage || response.statusText || "Long-Term Memory request failed");
  Object.assign(error, { status: response.status });
  // An unexpected failure has no message for users: LTM's route fallback, or the Engine's generic 500 for a
  // route without routeError. The caller's own localized message shows instead.
  if (!serverMessage || payload?.code === "ltm_unexpected_failure" || serverMessage === "Internal Server Error")
    withoutUserMessage(error);
  if (typeof payload?.code === "string") Object.assign(error, { code: payload.code });
  return error;
}

export async function request<TResponse, TBody = unknown>(
  path: string,
  method = "GET",
  body?: TBody,
  signal?: AbortSignal,
): Promise<TResponse> {
  const headers = new Headers();
  if (body !== undefined) headers.set("Content-Type", "application/json");

  const response = await requestRaw(path, {
    method,
    headers,
    signal,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) throw await failedResponseError(response);
  return response.json() as Promise<TResponse>;
}

/** Saves the whole memory vault and settings as long-term-memory-backup.json. Throws when the export fails. */
export async function downloadBackup(): Promise<void> {
  const response = await requestRaw("/backup/export");
  if (!response.ok) throw await failedResponseError(response);
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "long-term-memory-backup.json";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export async function requestHost<TResponse>(path: string, method = "GET", body?: unknown): Promise<TResponse> {
  const headers = new Headers(getAdminSecretHeader());
  headers.set(CSRF_HEADER, CSRF_HEADER_VALUE);
  if (body !== undefined) headers.set("Content-Type", "application/json");
  const response = await fetch(path, {
    method,
    headers,
    cache: "no-store",
    credentials: "same-origin",
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as {
      error?: unknown;
    } | null;
    const serverMessage = typeof payload?.error === "string" ? payload.error : "";
    const error = new Error(serverMessage || response.statusText || "Marinara request failed");
    throw serverMessage ? error : withoutUserMessage(error);
  }
  return response.json() as Promise<TResponse>;
}

export async function requestAllNotes<T>(path: string): Promise<T[]> {
  const notes: T[] = [];
  for (let offset = 0; offset < 100_000; offset += 500) {
    const page = await request<T[]>(`${path}${path.includes("?") ? "&" : "?"}limit=500&offset=${offset}`);
    notes.push(...page);
    if (page.length < 500) return notes;
  }
  const overflow = await request<T[]>(`${path}${path.includes("?") ? "&" : "?"}limit=500&offset=100000`);
  if (overflow.length) throw withoutUserMessage(new Error("Long-Term Memory note limit exceeded (100,000 notes)"));
  return notes;
}

export async function requestNotesByIds<T extends { id: string }>(
  ids: readonly string[],
  signal?: AbortSignal,
  allowMissing = false,
) {
  const requestedIds = [...new Set(ids)];
  if (!requestedIds.length) return [] as T[];
  const notesById = new Map<string, T>();
  for (let offset = 0; offset < requestedIds.length; offset += MAX_NOTE_IDS_PER_REQUEST) {
    const params = new URLSearchParams({
      ids: requestedIds.slice(offset, offset + MAX_NOTE_IDS_PER_REQUEST).join(","),
    });
    const notes = await request<T[]>(`/notes?${params}`, "GET", undefined, signal);
    for (const note of notes) notesById.set(note.id, note);
  }
  const missingIds = requestedIds.filter((id) => !notesById.has(id));
  if (missingIds.length && !allowMissing)
    throw withoutUserMessage(
      new Error(
        `Long-Term Memory context unavailable for ${missingIds.length} note${missingIds.length === 1 ? "" : "s"}.`,
      ),
    );
  return requestedIds.flatMap((id) => {
    const note = notesById.get(id);
    return note ? [note] : [];
  });
}

/** Source previews can span several pages; detail requests retain the server's 100-ID limit. */
export async function fetchSourceDetails(
  body: LtmSourceDetailsRequest,
  signal?: AbortSignal,
): Promise<LtmSourceDetailsResponse> {
  const result: LtmSourceDetailsResponse = { source: body.source, details: [], missingSourceIds: [] };
  const sourceIds = [...new Set(body.sourceIds)];
  for (let offset = 0; offset < sourceIds.length; offset += MAX_NOTE_IDS_PER_REQUEST) {
    const page = await request<LtmSourceDetailsResponse>(
      "/import/source-details",
      "POST",
      {
        ...body,
        sourceIds: sourceIds.slice(offset, offset + MAX_NOTE_IDS_PER_REQUEST),
      },
      signal,
    );
    result.details.push(...page.details);
    result.missingSourceIds.push(...page.missingSourceIds);
  }
  return result;
}

/** Hides sources from the Sources list, or shows them again, 100 ids a request. Gives how many changed. */
export async function setSourcesHidden(
  source: LtmSourceVisibilityRequest["source"],
  sourceIds: readonly string[],
  hidden: boolean,
): Promise<number> {
  const ids = [...new Set(sourceIds)];
  let changed = 0;
  for (let offset = 0; offset < ids.length; offset += MAX_NOTE_IDS_PER_REQUEST) {
    const result = await request<LtmSourceVisibilityResponse, LtmSourceVisibilityRequest>(
      "/import/source-visibility",
      "POST",
      { source, sourceIds: ids.slice(offset, offset + MAX_NOTE_IDS_PER_REQUEST), hidden },
    );
    changed += result.changed;
  }
  return changed;
}

/**
 * Invalidations must name each affected resource rather than clearing the package cache, except
 * where the whole vault is replaced (backup import, delete all): those pass `queryKeys.root` alone.
 * The returned promise resolves once the active queries have refetched, so callers read the result
 * from the cache instead of fetching again.
 */
export async function invalidateLtmQueries(client: QueryClient, keys: readonly QueryKey[]): Promise<void> {
  await Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

// The Engine's own limit is none; this only keeps each request small.
const UNHIDE_IDS_PER_REQUEST = 500;

/**
 * Shows hand-hidden messages to the AI again, with the body the Engine's /unhide sends. It never throws: `updated`
 * counts what the Engine reports it changed (messages already visible or gone are not counted) and `error` is the
 * request that failed, so a half-finished unhide is told as it is.
 * ponytail: the package client calls the Engine's chat route itself, because the host capability that hides messages
 * skips every message the user set by hand. A host capability for a user-initiated unhide would replace this call.
 */
export async function unhideHandHiddenMessages(chatId: string, messageIds: readonly string[]) {
  let updated = 0;
  for (let start = 0; start < messageIds.length; start += UNHIDE_IDS_PER_REQUEST) {
    try {
      const result = await requestHost<{ updated?: number }>(
        `/api/chats/${encodeURIComponent(chatId)}/messages/bulk-hidden`,
        "PATCH",
        { messageIds: messageIds.slice(start, start + UNHIDE_IDS_PER_REQUEST), hidden: false },
      );
      updated += typeof result?.updated === "number" ? result.updated : 0;
    } catch (error) {
      return { updated, error };
    }
  }
  return { updated, error: undefined };
}
