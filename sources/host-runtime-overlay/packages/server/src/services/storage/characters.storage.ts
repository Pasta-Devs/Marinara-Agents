// Characters and personas through api.runtime.resources (Pasta-Devs/Marinara-Agents#2242, capability API 1.819).
//
// This replaces the Engine's characters storage at the same path, so package code and the bundled Engine modules that
// import it (lorebook, macro and marker expansion) all read through the Engine's live storage instead of a bundled
// copy and its table declarations. A copy reads a newer storage format with the old shape and returns blank fields;
// that happened to personas on storage format 11 (Pasta-Devs/Marinara-Engine#9023).
//
// Rows keep the bundled storage's shapes: `data` is the stored JSON string, groups keep `characterIds` as a JSON
// string. The one write is `updateExtensions`: each key replaces the stored value whole, other keys and the card's
// authored fields stay, and the Engine queues it behind its own saves of that card. It needs `character-write`.
// Every other method of the Engine storage refuses by name, so a bundled caller fails loudly instead of with
// "is not a function".

import {
  hostRuntime,
  requireHostMember,
  type HostCharacterGroupRow,
  type HostCharacterPageOptions,
  type HostCharacterRow,
  type HostCharacterSummary,
} from "../../lib/host-runtime.js";

export type CharacterRow = HostCharacterRow;
export type CharacterListPageOptions = HostCharacterPageOptions;

// The Engine storage's other methods. None is called by a package today; each refuses rather than going missing.
const REFUSED = [
  "getByIds",
  "update",
  "listVersions",
  "getVersionById",
  "createVersionSnapshot",
  "create",
  "updateAvatar",
  "restoreVersion",
  "deleteVersion",
  "remove",
  "duplicateCharacter",
  "listPersonasPage",
  "listPersonaVersions",
  "getPersonaVersionById",
  "createPersonaVersionSnapshot",
  "createPersona",
  "setActivePersona",
  "removePersona",
  "duplicatePersona",
  "updatePersona",
  "restorePersonaVersion",
  "deletePersonaVersion",
  "getGroupById",
  "createGroup",
  "updateGroup",
  "removeGroup",
  "listPersonaGroups",
  "getPersonaGroupById",
  "createPersonaGroup",
  "updatePersonaGroup",
  "removePersonaGroup",
] as const;

function resources(feature: string) {
  return requireHostMember(feature, hostRuntime().resources);
}

function member<T>(feature: string, value: T | undefined): T {
  return requireHostMember(feature, value);
}

/** `db` is ignored: the Engine reads its own store. Kept so callers build it the way they built the bundled one. */
export function createCharactersStorage(_db?: unknown) {
  const refused = Object.fromEntries(
    REFUSED.map((key) => [
      key,
      async () => {
        throw new Error(`${key} is not available to packages; characters are read through api.runtime.resources.`);
      },
    ]),
  ) as Record<(typeof REFUSED)[number], () => Promise<never>>;
  return {
    ...refused,

    async getById(id: string): Promise<CharacterRow | null> {
      const host = resources("Reading characters");
      const rows = await member("Reading characters", host.getCharacters?.bind(host))([id]);
      return rows.find((row) => row.id === id) ?? null;
    },

    /** Every character, most recently updated first. */
    async list(): Promise<CharacterRow[]> {
      const host = resources("Reading characters");
      return member("Reading characters", host.getCharacters?.bind(host))();
    },

    async listGroups(): Promise<HostCharacterGroupRow[]> {
      const host = resources("Reading character groups");
      return member("Reading character groups", host.listCharacterGroups?.bind(host))();
    },

    /** The library's search and sort; the Engine clamps `limit` to 1..100. */
    async listPage(options: CharacterListPageOptions) {
      const host = resources("Listing characters");
      return member("Listing characters", host.listCharactersPage?.bind(host))(options);
    },

    async listSummariesByIds(ids: string[]): Promise<HostCharacterSummary[]> {
      const host = resources("Listing characters");
      return member("Listing characters", host.listCharacterSummaries?.bind(host))(ids);
    },

    /** Set top-level keys of `data.extensions`; null clears one. Resolves the updated row, or null for an unknown id. */
    async updateExtensions(id: string, patch: Record<string, unknown>): Promise<CharacterRow | null> {
      const host = resources("Saving to a character");
      return member("Saving to a character", host.updateCharacterExtensions?.bind(host))(id, patch);
    },

    async getPersona(id: string): Promise<any> {
      const records = await resources("Reading personas").listPersonas([id]);
      const record = records.find((entry) => entry.id === id);
      return record ? personaRowFromRecord(record) : null;
    },

    async listPersonas(): Promise<any[]> {
      return (await resources("Reading personas").listPersonas()).map(personaRowFromRecord);
    },
  };
}

// --- Persona records: flat row or character card (Pasta-Devs/Marinara-Agents#2554) ------------------------------
//
// Engines before Pasta-Devs/Marinara-Engine#10015's D2 hand a persona's `data` as the flat persona row. From D2 on it is
// a character card like `getCharacters` hands out: authored fields at the top, persona values under `data.extensions`,
// and `comment`, `avatarPath`, `isActive`, `createdAt`, `updatedAt` on the record. The bundled code reads the flat
// row, so a card becomes one here, column for column as the Engine's `personaRowFromStored` builds it. Two columns
// differ on purpose: an `imageAppearanceEnabled` that is not `true` reads "false" (the Engine writes String(value), so
// "undefined" when it is missing and "yes" for "yes"), and a missing `cardFieldAlternatives` reads "[]" (the Engine
// writes ""), so no bundled JSON.parse meets an empty string.

type PersonaRecord = { id: string; data: unknown } & Record<string, unknown>;
type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => !!value && typeof value === "object" && !Array.isArray(value);

function parsedObject(value: unknown): Json | null {
  if (typeof value !== "string") return isObject(value) ? value : null;
  try {
    const parsed: unknown = JSON.parse(value);
    return isObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

const text = (value: unknown, fallback = "") => (typeof value === "string" ? value : fallback);
const json = (value: unknown, fallback: string) =>
  value === undefined ? fallback : (JSON.stringify(value) ?? fallback);
const DEFAULT_PERSONA_BARS = [
  { name: "Satiety", value: 100, max: 100, color: "#f59e0b" },
  { name: "Energy", value: 100, max: 100, color: "#22c55e" },
  { name: "Hygiene", value: 100, max: 100, color: "#3b82f6" },
  { name: "Mood", value: 100, max: 100, color: "#eab308" },
];

/** The card's status bars and game settings as one `personaStats` value, as the Engine's `personaFromCard` folds them. */
function personaStatsText(ext: Json): string {
  const bars = isObject(ext.personaStats) ? ext.personaStats : null;
  const rpgStats = isObject(ext.rpgStats) ? ext.rpgStats : undefined;
  if (!bars && !rpgStats && !ext.combatIcon && !ext.rulesetSheets) return "";
  return json(
    {
      ...(bars ?? { enabled: rpgStats?.enabled ?? false, bars: DEFAULT_PERSONA_BARS }),
      rpgStats,
      combatIcon: ext.combatIcon,
      rulesetSheets: ext.rulesetSheets,
    },
    "",
  );
}

/**
 * The flat persona row the bundled code reads, from either record shape. A `data` holding an `extensions` object is a
 * card; any other object is already the flat row and passes through unchanged. A JSON string is parsed first.
 */
export function personaRowFromRecord(record: PersonaRecord): any {
  const data = parsedObject(record.data);
  if (!data) return record.data ?? null;
  if (!isObject(data.extensions)) return data;
  const ext = data.extensions;
  const textColumns = {
    name: data.name,
    creator: data.creator,
    summary: data.summary,
    mes_example: data.mes_example,
    description: data.description,
    personality: data.personality,
    scenario: data.scenario,
    creatorNotes: data.creator_notes,
    phoneticName: ext.phoneticName,
    backstory: ext.backstory,
    appearance: ext.appearance,
    publicFace: ext.publicFace,
    imageAppearance: ext.imageAppearance,
    imageNegativeTags: ext.imageNegativeTags,
    nameColor: ext.nameColor,
    dialogueColor: ext.dialogueColor,
    boxColor: ext.boxColor,
    convoDisplayName: ext.convoDisplayName,
    aboutMe: ext.aboutMe,
  };
  return {
    id: record.id,
    comment: text(record.comment ?? data.comment),
    avatarPath: text(record.avatarPath ?? data.avatarPath) || null,
    isActive: String(record.isActive ?? data.isActive ?? false) === "true" ? "true" : "false",
    createdAt: text(record.createdAt ?? data.createdAt),
    updatedAt: text(record.updatedAt ?? data.updatedAt),
    ...Object.fromEntries(Object.entries(textColumns).map(([key, value]) => [key, text(value)])),
    personaVersion: text(data.character_version, "1.0"),
    versioningEnabled: ext.versioningEnabled === false ? "false" : "true",
    imageAppearanceEnabled: ext.imageAppearanceEnabled === true ? "true" : "false",
    characterSheetImageId: typeof ext.characterSheetImageId === "string" ? ext.characterSheetImageId : null,
    useCharacterSheetAsReference: ext.useCharacterSheetAsReference ? "true" : "false",
    avatarCrop: isObject(ext.avatarCrop) ? json(ext.avatarCrop, "") : "",
    trackerCardColors: json(ext.trackerCardColors ?? { mode: "chat" }, '{"mode":"chat"}'),
    personaStats: personaStatsText(ext),
    tags: json(data.tags ?? [], "[]"),
    savedStatusOptions: json(ext.savedStatusOptions ?? [], "[]"),
    nameAliases: json(ext.nameAliases ?? [], "[]"),
    cardFieldAlternatives: json(ext.cardFieldAlternatives ?? [], "[]"),
    convoBehavior: ext.convoBehavior == null ? "" : json(ext.convoBehavior, ""),
  };
}
