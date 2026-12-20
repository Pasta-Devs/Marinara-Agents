import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { isRecord } from "@helper-kit/readers";
import { api } from "../lib/api-client";
import { collectAllPaginatedItems, LIBRARY_PAGE_SIZE, type PaginatedList } from "../lib/list-pagination";
import { PROFESSOR_MARI_ID, type Persona } from "@marinara-engine/shared";
import type { CustomKind } from "../lib/custom-emoji";

export const characterKeys = {
  all: ["characters"] as const,
  list: () => [...characterKeys.all, "list"] as const,
  listWithBuiltIns: () => [...characterKeys.all, "list", "with-built-ins"] as const,
  summariesRoot: () => [...characterKeys.all, "summaries"] as const,
  detail: (id: string) => [...characterKeys.all, "detail", id] as const,
  versions: (id: string) => [...characterKeys.detail(id), "versions"] as const,
  gallery: (id: string) => [...characterKeys.all, "gallery", id] as const,
  personaGallery: (id: string) => ["persona-gallery", id] as const,
  personas: ["personas"] as const,
  personaActive: () => [...characterKeys.personas, "active"] as const,
  personaDetail: (id: string) => [...characterKeys.personas, "detail", id] as const,
  groups: ["character-groups"] as const,
};

// Characters

type UseCharactersOptions =
  | boolean
  | {
      enabled?: boolean;
      includeBuiltIn?: boolean;
    };

export function useCharacters(options: UseCharactersOptions = true) {
  const enabled = typeof options === "boolean" ? options : (options.enabled ?? true);
  const includeBuiltIn = typeof options === "object" ? options.includeBuiltIn === true : false;

  return useQuery({
    queryKey: includeBuiltIn ? characterKeys.listWithBuiltIns() : characterKeys.list(),
    queryFn: async () => {
      // Since Pasta-Devs/Marinara-Engine#9114 the route answers one page per call, so the list is drained page by page
      // like the Engine's own hook; every Engine these packages support answers paged reads (Marinara-Agents#2318).
      // A card restamped mid-drain can land on two pages, so ids are deduplicated as the Engine does.
      const seen = new Set<unknown>();
      const characters = (await fetchAllCharacterPages({ includeBuiltIn })).filter((character) =>
        seen.has(character.id) ? false : (seen.add(character.id), true),
      );
      if (includeBuiltIn) return characters;
      return characters.filter((character) => character.id !== PROFESSOR_MARI_ID);
    },
    enabled,
    staleTime: 5 * 60_000,
  });
}

export function fetchAllCharacterPages(
  options: {
    includeBuiltIn?: boolean;
    search?: string;
    sort?: string;
  } = {},
) {
  const includeBuiltIn = options.includeBuiltIn === true;
  const search = (options.search ?? "").trim();
  const sort = options.sort ?? "";

  return collectAllPaginatedItems<Record<string, unknown>>((offset) => {
    const params = new URLSearchParams({
      limit: String(LIBRARY_PAGE_SIZE),
      offset: String(offset),
    });
    if (includeBuiltIn) params.set("includeBuiltIn", "true");
    if (search) params.set("search", search);
    if (sort) params.set("sort", sort);
    return api.get<PaginatedList<Record<string, unknown>>>(`/characters?${params.toString()}`);
  });
}

export function useUpdateCharacter() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      ...data
    }: {
      id: string;
      data?: Record<string, unknown>;
      avatarPath?: string;
      comment?: string;
      versionSource?: string;
      versionReason?: string;
      skipVersionSnapshot?: boolean;
    }) => api.patch(`/characters/${id}`, data),
    onSuccess: (updatedCharacter, variables) => {
      const updatedRow = isRecord(updatedCharacter) ? updatedCharacter : null;
      const updatedId = typeof updatedRow?.id === "string" ? updatedRow.id : variables.id;
      if (updatedRow) {
        qc.setQueryData<unknown[] | undefined>(characterKeys.list(), (old) => {
          if (!Array.isArray(old)) return old;

          return old.map((character) => {
            if (!isRecord(character) || character.id !== updatedId) return character;
            return { ...character, ...updatedRow };
          });
        });
        qc.setQueryData(characterKeys.detail(updatedId), (old: unknown) => {
          if (!isRecord(old)) return updatedRow;
          return { ...old, ...updatedRow };
        });
      }
      qc.invalidateQueries({ queryKey: characterKeys.list() });
      qc.invalidateQueries({ queryKey: characterKeys.summariesRoot() });
      qc.invalidateQueries({ queryKey: characterKeys.detail(updatedId) });
      qc.invalidateQueries({ queryKey: characterKeys.versions(updatedId) });
    },
  });
}

export interface CharacterGalleryImage {
  id: string;
  characterId: string;
  filePath: string;
  prompt: string;
  provider: string;
  model: string;
  width: number | null;
  height: number | null;
  customKind: CustomKind | null;
  customName: string | null;
  createdAt: string;
  url: string;
}

export function useCharacterGalleryImages(characterId: string | null) {
  return useQuery({
    queryKey: characterKeys.gallery(characterId ?? ""),
    queryFn: () => api.get<CharacterGalleryImage[]>(`/characters/${characterId}/gallery`),
    enabled: !!characterId,
    staleTime: 5 * 60_000,
  });
}

// Persona Gallery

export interface PersonaGalleryImage {
  id: string;
  personaId: string;
  filePath: string;
  prompt: string;
  provider: string;
  model: string;
  width: number | null;
  height: number | null;
  customKind: CustomKind | null;
  customName: string | null;
  createdAt: string;
  url: string;
}

export function usePersonaGalleryImages(personaId: string | null) {
  return useQuery({
    queryKey: characterKeys.personaGallery(personaId ?? ""),
    queryFn: () => api.get<PersonaGalleryImage[]>(`/characters/personas/${personaId}/gallery`),
    enabled: !!personaId,
    staleTime: 5 * 60_000,
  });
}

// Personas

export function usePersonas(enabled = true) {
  return useQuery({
    queryKey: characterKeys.personas,
    queryFn: () => api.get<unknown[]>("/characters/personas/list"),
    enabled,
    staleTime: 5 * 60_000,
  });
}

export function usePersona(id: string | null) {
  return useQuery({
    queryKey: characterKeys.personaDetail(id ?? ""),
    queryFn: () => api.get<Persona>(`/characters/personas/${id}`),
    enabled: !!id,
    retry: false,
    staleTime: 5 * 60_000,
  });
}

export function useActivePersona(enabled = true) {
  return useQuery({
    queryKey: characterKeys.personaActive(),
    queryFn: () => api.get<Persona | null>("/characters/personas/active"),
    enabled,
    retry: false,
    staleTime: 5 * 60_000,
  });
}

// Character Groups

export function useCharacterGroups() {
  return useQuery({
    queryKey: characterKeys.groups,
    queryFn: () => api.get<unknown[]>("/characters/groups/list"),
  });
}
