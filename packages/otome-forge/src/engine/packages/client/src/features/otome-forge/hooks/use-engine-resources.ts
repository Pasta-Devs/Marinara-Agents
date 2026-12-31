// Otome Hearth: the Engine's connections, characters, personas and lorebooks, for setup and Settings (Story Writer's
// pattern)
// Rows are read defensively: the Engine stores flags as "true"/"false" strings, and older routes return arrays where
// newer ones page. Characters are paged until `hasMore` clears.
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { isRecord } from "@helper-kit/readers";
import { api } from "../../../lib/api-client";
import { avatarCropOf, type AvatarCrop } from "../components/Avatar";
import { speechSource } from "../lib/audio";
import { musicAssetFolders } from "../shared/audio";

export interface ConnectionOption {
  id: string;
  name: string;
  model: string;
  provider: string;
  isDefault: boolean;
  /** The context window the connection is set to, in tokens, when the Engine lists one. */
  maxContext: number | null;
}

export interface PickerItem {
  id: string;
  name: string;
  avatarUrl: string | null;
  /** The crop chosen for the avatar in the Engine, when it has one. */
  avatarCrop: AvatarCrop | null;
  detail: string;
  /**
   * The card's or persona's title / comment in the Engine ("Modern AU version"), "" without one (#2365): it tells
   * apart two cards with the same name.
   */
  title: string;
}

type Row = Record<string, unknown>;

const STALE_TIME = 30_000;
// The catalog route caps a page at 100 rows; a library past 2,000 characters lists its first 2,000 by name.
const CHARACTER_PAGE_SIZE = 100;
export const MAX_CHARACTERS = 2_000;
const DETAIL_CHARS = 140;
const NON_TEXT_PROVIDERS = new Set(["image_generation", "video_generation", "audio_generation", "audio", "decision"]);
const IMAGE_PROVIDER = "image_generation";
const VIDEO_PROVIDER = "video_generation";
const AUDIO_PROVIDER = "audio_generation";

export const engineResourceKeys = {
  connections: ["otome-forge", "engine", "connections"] as const,
  musicFolders: ["otome-forge", "engine", "music-folders"] as const,
  characters: ["otome-forge", "engine", "characters"] as const,
  personas: ["otome-forge", "engine", "personas"] as const,
  backgrounds: ["otome-forge", "engine", "backgrounds"] as const,
  lorebooks: ["otome-forge", "engine", "lorebooks"] as const,
  voices: ["otome-forge", "engine", "voices"] as const,
};

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function rowsOf(value: unknown): Row[] {
  const list = Array.isArray(value) ? value : isRecord(value) && Array.isArray(value.items) ? value.items : [];
  return list.filter(isRecord);
}

function detailOf(...values: unknown[]): string {
  const value = values.map((candidate) => text(candidate).replace(/\s+/g, " ").trim()).find(Boolean) ?? "";
  return value.length > DETAIL_CHARS ? `${value.slice(0, DETAIL_CHARS - 1).trimEnd()}…` : value;
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

function toItem(row: Row): PickerItem[] {
  const id = text(row.id);
  const name = text(row.name).trim();
  if (!id || !name) return [];
  // The Engine serves avatarPath as a ready URL.
  return [
    {
      id,
      name,
      avatarUrl: text(row.avatarPath).trim() || null,
      avatarCrop: avatarCropOf(row.avatarCrop),
      detail: detailOf(row.summary, row.description),
      title: text(row.comment).replace(/\s+/g, " ").trim(),
    },
  ];
}

/** Whether a picker item's name or title contains `query` (already lower-cased). */
export function pickerMatches(item: Pick<PickerItem, "name" | "title">, query: string): boolean {
  return item.name.toLocaleLowerCase().includes(query) || item.title.toLocaleLowerCase().includes(query);
}

/**
 * A list's load state as its screens read it. Try again after a failed first load is not a first load: TanStack Query
 * clears the error and reads as pending while it asks again, which would swap the failed notice (and its focused
 * button) for the loading line. So `isError` holds until the retry settles, and `retrying` says one is running.
 */
function loadState(query: UseQueryResult<unknown>) {
  const retrying = query.isFetching && query.errorUpdatedAt > query.dataUpdatedAt;
  return {
    isLoading: query.isLoading && !retrying,
    isError: query.isError || retrying,
    retrying,
    /** Asks the Engine again: after a failed load, or once the player has added one in the Engine. */
    refetch: query.refetch,
  };
}

export interface SpeechVoice {
  id: string;
  name: string;
}

/** The voices of a GET /tts/voices reply, by name: the named ones when the Engine lists names, else the plain ids. */
export function speechVoices(value: unknown): SpeechVoice[] {
  const reply = isRecord(value) ? value : {};
  const named = rowsOf(reply.voiceOptions).map((row) => ({
    id: text(row.id).trim(),
    name: text(row.name).trim() || text(row.id).trim(),
  }));
  const plain = (Array.isArray(reply.voices) ? reply.voices : []).map((id) => ({
    id: text(id).trim(),
    name: text(id).trim(),
  }));
  const byId = new Map((named.length ? named : plain).filter((voice) => voice.id).map((voice) => [voice.id, voice]));
  return [...byId.values()].sort(byName);
}

/**
 * #3137: the voice service the Engine's voice settings use (lib/audio.ts speechSource, "" while speech is off or not
 * read yet) and the voices it offers. The service is kept when only its list fails to load.
 */
export function useSpeechVoices() {
  const config = useQuery({
    queryKey: engineResourceKeys.voices,
    queryFn: () => api.get<unknown>("/tts/config"),
    staleTime: STALE_TIME,
  });
  const source = speechSource(config.data);
  const connectionId = isRecord(config.data) ? text(config.data.connectionId).trim() : "";
  const voices = useQuery({
    queryKey: [...engineResourceKeys.voices, source],
    queryFn: async () =>
      speechVoices(
        await api.get<unknown>(`/tts/voices${connectionId ? `?connectionId=${encodeURIComponent(connectionId)}` : ""}`),
      ),
    enabled: !!source,
    staleTime: STALE_TIME,
  });
  return {
    source,
    known: config.isSuccess,
    voices: voices.data ?? [],
    ...loadState(config.isSuccess ? voices : config),
  };
}

/** Nonempty Music folders from the Engine's public, host-listed asset manifest. */
export function useMusicFolders() {
  const query = useQuery({
    queryKey: engineResourceKeys.musicFolders,
    queryFn: async () => {
      const manifest = await api.get<unknown>("/game-assets/manifest");
      return musicAssetFolders(isRecord(manifest) ? manifest.assets : undefined);
    },
    staleTime: STALE_TIME,
  });
  return { folders: query.data ?? [], ...loadState(query) };
}

// Backgrounds (#2147)

export interface BackgroundOption {
  url: string;
  /** The file's name without its extension. */
  name: string;
  tags: string[];
}

/** The library's raster backgrounds (the player's and Game Assets'), favourites first; S/art/image-client.ts's rule. */
function toBackgrounds(rows: Row[]): BackgroundOption[] {
  const listed = rows.flatMap((row) => {
    const url = text(row.url);
    if (!/^\/api\/(?:backgrounds|game-assets)\/file\/[^?#\\]+\.(?:png|jpe?g|webp|gif|avif)$/iu.test(url)) return [];
    const name = (text(row.filename) || safeDecode(url.split("/").pop() ?? "")).replace(/\.[^.]+$/u, "");
    const tags = Array.isArray(row.tags) ? row.tags.map(text).filter(Boolean) : [];
    return [{ url, name, tags, favorite: row.favorite === true || row.favorite === "true" }];
  });
  return listed
    .sort((a, b) => Number(b.favorite) - Number(a.favorite))
    .map(({ favorite: _favorite, ...background }) => background);
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

const NO_BACKGROUNDS: BackgroundOption[] = [];

/** The Engine's background library, for choosing a place's picture without painting it. */
export function useEngineBackgrounds() {
  const query = useQuery({
    queryKey: engineResourceKeys.backgrounds,
    queryFn: async () => rowsOf(await api.get<unknown>("/backgrounds")),
    staleTime: STALE_TIME,
    select: toBackgrounds,
  });
  return { backgrounds: query.data ?? NO_BACKGROUNDS, ...loadState(query) };
}

// Connections

export interface ConnectionLists {
  text: ConnectionOption[];
  image: ConnectionOption[];
  /** #3169: the connections that make the animated scenes. */
  video: ConnectionOption[];
  /** Audio connections that make music (`provider === "audio_generation"`, music on). */
  music: ConnectionOption[];
  /**
   * Text connections with an embedding model of their own (Memory recall embeddings): an Embedding model set, or an
   * Embedding Connection that has one (or the Local Model sidecar). The server checks the choice when it is saved.
   */
  embeddings: ConnectionOption[];
}

const NO_CONNECTIONS: ConnectionLists = { text: [], image: [], video: [], music: [], embeddings: [] };
/** The Engine's Local Model sidecar as an Embedding Connection (shared LOCAL_SIDECAR_CONNECTION_ID). */
const LOCAL_SIDECAR_ID = "__local_sidecar__";

function toConnectionLists(rows: Row[]): ConnectionLists {
  const lists: ConnectionLists = { text: [], image: [], video: [], music: [], embeddings: [] };
  const withModel = new Set(rows.filter((row) => text(row.embeddingModel).trim()).map((row) => text(row.id)));
  withModel.add(LOCAL_SIDECAR_ID);
  for (const row of rows) {
    const id = text(row.id);
    const provider = text(row.provider);
    if (!id || row.profileImportReviewRequired === "true") continue;
    const option: ConnectionOption = {
      id,
      name: text(row.name).trim() || text(row.model) || id,
      model: text(row.model),
      provider,
      isDefault: row.isDefault === "true" || row.isDefault === true,
      maxContext: Number(row.maxContext) > 0 ? Number(row.maxContext) : null,
    };
    if (provider === IMAGE_PROVIDER) lists.image.push(option);
    else if (provider === VIDEO_PROVIDER) lists.video.push(option);
    else if (provider === AUDIO_PROVIDER) {
      if (row.audioMusic === "true" || row.audioMusic === true) lists.music.push(option);
    } else if (!NON_TEXT_PROVIDERS.has(provider)) {
      lists.text.push(option);
      if (withModel.has(id) || withModel.has(text(row.embeddingConnectionId))) lists.embeddings.push(option);
    }
  }
  lists.text.sort(byName);
  lists.embeddings.sort(byName);
  lists.image.sort(byName);
  lists.video.sort(byName);
  lists.music.sort(byName);
  return lists;
}

const fetchConnections = async () => rowsOf(await api.get<unknown>("/connections"));

/** Text connections (for the story's jobs), image, video and music connections. */
export function useConnections() {
  const query = useQuery({
    queryKey: engineResourceKeys.connections,
    queryFn: fetchConnections,
    staleTime: STALE_TIME,
    select: toConnectionLists,
  });
  return {
    ...(query.data ?? NO_CONNECTIONS),
    ...loadState(query),
  };
}

/** Each text, image and video connection's name by its id. */
function connectionNames(rows: Row[]): Record<string, string> {
  const { text: textConnections, image, video } = toConnectionLists(rows);
  return Object.fromEntries([...textConnections, ...image, ...video].map(({ id, name }) => [id, name]));
}

/**
 * #2594: the text, image and video connections' names by id, from the list useConnections loads (this asks for nothing), or
 * undefined until it is here. The caller renders again when it arrives, so a provider failure shown before then names
 * its connection.
 */
export function useConnectionNames(): Readonly<Record<string, string>> | undefined {
  return useQuery({
    queryKey: engineResourceKeys.connections,
    queryFn: fetchConnections,
    staleTime: STALE_TIME,
    select: connectionNames,
    enabled: false,
  }).data;
}

/** The Engine's default text connection, else the first one. */
export function defaultTextConnectionId(connections: ConnectionOption[]): string {
  return (connections.find((connection) => connection.isDefault) ?? connections[0])?.id ?? "";
}

// Characters (paged) and personas

async function fetchCharacters(): Promise<PickerItem[]> {
  const items: PickerItem[] = [];
  let offset = 0;
  while (offset < MAX_CHARACTERS) {
    const params = new URLSearchParams({
      limit: String(CHARACTER_PAGE_SIZE),
      offset: String(offset),
      sort: "name-asc",
    });
    const page = await api.get<unknown>(`/characters/catalog?${params.toString()}`);
    const rows = rowsOf(page);
    items.push(...rows.flatMap(toItem));
    if (!isRecord(page) || page.hasMore !== true || rows.length === 0) break;
    offset += rows.length;
  }
  return items.slice(0, MAX_CHARACTERS);
}

const NO_ITEMS: PickerItem[] = [];

export function useCharacterOptions() {
  const query = useQuery({ queryKey: engineResourceKeys.characters, queryFn: fetchCharacters, staleTime: STALE_TIME });
  return {
    items: query.data ?? NO_ITEMS,
    ...loadState(query),
    isSuccess: query.isSuccess,
  };
}

const toPersonaItems = (rows: Row[]) => rows.flatMap(toItem).sort(byName);

export function usePersonaOptions() {
  const query = useQuery({
    queryKey: engineResourceKeys.personas,
    queryFn: async () => rowsOf(await api.get<unknown>("/characters/personas/list")),
    staleTime: STALE_TIME,
    select: toPersonaItems,
  });
  return {
    items: query.data ?? NO_ITEMS,
    ...loadState(query),
    isSuccess: query.isSuccess,
  };
}

// Lorebooks (#2637)

export interface LorebookOption {
  id: string;
  name: string;
  /** Switched on in the Engine: a story skips one that is off. */
  enabled: boolean;
}

/** The library's lorebooks by name (the Engine's own hidden ones left out, as Story Writer leaves them). */
const toLorebooks = (rows: Row[]): LorebookOption[] =>
  rows
    .flatMap((row) => {
      const id = text(row.id);
      const name = text(row.name).trim();
      if (!id || !name || row.hiddenFromLibrary === true) return [];
      return [{ id, name, enabled: row.enabled !== false && row.enabled !== "false" }];
    })
    .sort(byName);

const NO_LOREBOOKS: LorebookOption[] = [];

export function useLorebookOptions() {
  const query = useQuery({
    queryKey: engineResourceKeys.lorebooks,
    queryFn: async () => rowsOf(await api.get<unknown>("/lorebooks")),
    staleTime: STALE_TIME,
    select: toLorebooks,
  });
  return { items: query.data ?? NO_LOREBOOKS, ...loadState(query) };
}
