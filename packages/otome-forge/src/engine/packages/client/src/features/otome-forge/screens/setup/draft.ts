// Otome Hearth: the setup wizard's draft, kept on this device in `otome-forge:setup-draft:v1` until the world is made
// Browser storage may be missing, full or throw (private windows, blocked site data), so every access is guarded: the
// wizard still works, the draft just isn't kept. A stored draft is read field by field, so a damaged or older one
// keeps what it can. Nothing here is trusted by the server, which checks every limit again.
// #2570: the protagonist is an Engine persona or someone made new with the quiz and the sheet (SH/mc-quiz.ts); the
// draft keeps both, so switching between them loses nothing. Content comes before the protagonist, so Heat is chosen
// before the kinks field can be offered. #2576: Create your bible's quiz is kept the same way, one entry per story.
// #2925: an imported Bibles file (SH/bible-file.ts) is held in the draft while the wizard is open, never kept: its
// portraits would not fit the browser's storage. A kept draft reads back without it but keeps the love interests and
// the protagonist taken from it, so Cast and You ask for the file again (needBiblesFile); that file, imported again,
// leaves the choices made since as they were.
import { isRecord } from "@helper-kit/readers";
import {
  IMAGE_STYLE_MAX,
  enforceContent,
  intimacyOpen,
  normalizeContent,
  normalizeImageRating,
  type ContentSettings,
  type ImageRating,
} from "../../shared/content";
import type { Connections, Pronouns, SetupAudio, SetupInput } from "../../shared/api-types";
import type { BibleFile } from "../../shared/bible-file";
import { normalizeOtomeAudio } from "../../shared/audio";
import { ARCHETYPE_IDS, type ArchetypeId } from "../../shared/archetypes";
import { OWN_BANNED_PHRASES_MAX } from "../../shared/banned-phrases";
import { DAILY_MESSAGES_MAX, DATE_INVITES_MAX } from "../../shared/home";
import {
  MC_KINKS_MAX,
  MC_NAME_MAX,
  MC_SHEET_FIELDS,
  normalizeMcQuiz,
  normalizeMcSheet,
  sheetFieldMax,
  type McQuizAnswers,
  type McSheet,
} from "../../shared/mc-quiz";
import { MIN_AGE, PLAYER_AGE_MAX, PLAYER_AVATAR_MAX_BYTES } from "../../shared/player-bible";
import type { McAnswers } from "./McQuiz";

export const SETUP_DRAFT_KEY = "otome-forge:setup-draft:v1";

export const PREMISE_MAX = 2000;
export const TITLE_MAX = 120;
export const TRAITS_MAX = 5;
export const TRAIT_MAX = 40;
export const GOAL_MAX = 300;
export const NOTES_MAX = 500;
export const LI_NAME_MAX = 60;
export const PRONOUN_MAX = 40;
/** How much of a new protagonist's age as typed a kept draft holds (a valid one is at most 3 digits). */
const AGE_TEXT_MAX = 12;
export const LANGUAGE_MAX = 60;
/** Offered beside the language field; the value goes into prompts as written, so the names stay in English. */
export const LANGUAGE_SUGGESTIONS = [
  "English",
  "Spanish",
  "French",
  "German",
  "Italian",
  "Portuguese",
  "Polish",
  "Russian",
  "Ukrainian",
  "Japanese",
  "Korean",
  "Chinese",
  "Vietnamese",
  "Thai",
  "Indonesian",
  "Turkish",
  "Dutch",
  "Swedish",
  "Arabic",
  "Hebrew",
] as const;
import { LIS_MAX, LIS_MIN } from "../../shared/cast";
export { LIS_MIN, LIS_MAX };
/** Expressions are painted for love interests only in this release: five faces per look. */
export const FACES_PER_LOOK = 5;

/** #2570: Content comes before the protagonist. A stored draft keeps its step by name, whatever the order was. */
export const SETUP_STEPS = ["premise", "content", "protagonist", "cast", "connections", "review"] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

export const PRONOUN_PRESETS = {
  she: { subject: "she", object: "her", possessive: "her" },
  he: { subject: "he", object: "him", possessive: "his" },
  they: { subject: "they", object: "them", possessive: "their" },
} as const satisfies Record<string, Pronouns>;
export type PronounPreset = keyof typeof PRONOUN_PRESETS;

/** Pronouns are always chosen, never assumed: `preset` is null until the player picks. */
export interface PronounChoice {
  preset: PronounPreset | "custom" | null;
  custom: Pronouns;
}

/**
 * #2570: who the player plays. `mode` chooses between an Engine persona and someone made new; both sets of fields are
 * kept. Pronouns, traits, the goal and the kinks field serve either.
 */
export interface DraftProtagonist {
  /** #2925: "bible" plays the imported Bibles file's protagonist. */
  mode: "persona" | "quiz" | "bible";
  personaId: string;
  /** The chosen persona's name (shown only). */
  name: string;
  /** A new protagonist's name, as typed. */
  newName: string;
  /** A new protagonist's age as typed; "" lets the model pick an adult age. */
  age: string;
  pronouns: PronounChoice;
  traits: string[];
  goal: string;
  quiz: McQuizAnswers;
  /** The sheet as typed (trimmed only when sent). */
  sheet: McSheet;
  /** "Kinks and turn-ons" as typed: shown and sent only while Heat is NSFW. */
  kinks: string;
  /** A new protagonist's picture as a data URL, "" for none. Dropped from the kept draft when storage has no room. */
  avatar: string;
  /** The part of the quiz the player is on. */
  page: number;
}

export interface DraftLi {
  /** Local key for React lists; never sent. */
  key: string;
  /** #2925: "bible" is the imported Bibles file's love interest at `index`, under his own name. */
  source: "card" | "archetype" | "bible";
  index?: number;
  cardId: string;
  archetype: ArchetypeId | "";
  /** The card's name (shown only), or the name the player gives an archetype. */
  name: string;
  avatarUrl: string | null;
  notes: string;
  pronouns: PronounChoice;
}

export interface DraftImages {
  connectionId: string | null;
  rating: ImageRating;
  ask: boolean;
  expressions: boolean;
  /** The player's own image style ("" uses the Engine's style profile). */
  style: string;
  /** The Engine image style profile the pictures follow; "" is the Engine's default profile. */
  styleProfileId: string;
}

/** "" means "the same as the story connection" for every job but narration (image prompts: as Messages). */
export interface DraftConnections {
  narration: string;
  structured: string;
  chat: string;
  compress: string;
  imagePrompts: string;
  /** #3169: only Settings → Connections asks for it, while the animated scenes are on; "" is as Image prompts. */
  videoPrompts?: string;
}

/**
 * #2424: Settings → Connections' numbers as typed, asked at setup too: love interests who write first each day, group
 * chat squabbles each day, and date invitations each week.
 */
export interface DraftMessages {
  daily: string;
  squabbles: string;
  invites: string;
}

/** A number as typed, when it is a whole number from 0 to `max`; otherwise null. */
export function wholeOf(text: string, max: number): number | null {
  const value = text.trim() === "" ? Number.NaN : Number(text);
  return Number.isInteger(value) && value >= 0 && value <= max ? value : null;
}

/** The three numbers as POST /runs and POST /runs/:run/settings take them, or null while one is not a valid number. */
export function messageNumbersOf(
  text: DraftMessages,
): { dailyMessages: number; groupSquabbles: number; dateInvites: number } | null {
  const dailyMessages = wholeOf(text.daily, DAILY_MESSAGES_MAX);
  const groupSquabbles = wholeOf(text.squabbles, DAILY_MESSAGES_MAX);
  const dateInvites = wholeOf(text.invites, DATE_INVITES_MAX);
  return dailyMessages === null || groupSquabbles === null || dateInvites === null
    ? null
    : { dailyMessages, groupSquabbles, dateInvites };
}

export interface SetupDraft {
  version: 1;
  step: SetupStep;
  /** The furthest step the player has opened; the stepper marks only steps up to it as done. */
  reached: SetupStep;
  title: string;
  /** How the player wants the story written (tense, voice, pacing…): theirs, so never clipped. */
  writingStyle: string;
  /** The player's own banned phrases as typed, added to the built-in list (also in Settings → Content). */
  bannedPhrases: string;
  /** #2637: the Engine lorebooks the story uses, in the order ticked (also in Settings → Content). */
  lorebookIds: string[];
  premise: string;
  /** False to plan a character-driven romance without an overarching central mystery; defaults to true. */
  centralMystery: boolean;
  language: string;
  protagonist: DraftProtagonist;
  lis: DraftLi[];
  content: ContentSettings;
  images: DraftImages;
  connections: DraftConnections;
  messages: DraftMessages;
  /** #2448: Settings → Audio's voices and music, chosen before the prologue is written. */
  audio: SetupAudio;
  /** #2925: the Bibles file the player imported, as the server read it; never kept on this device. */
  imported: BibleFile | null;
}

/** The setup's voices and music from any stored or default audio settings (the kit bounds each field). */
export function setupAudioOf(value: unknown): SetupAudio {
  const { tts, otherVoices, emotionCues, soundCues, generate, chapterThemes, musicFolder, audioConnectionId } =
    normalizeOtomeAudio(value);
  return { tts, otherVoices, emotionCues, soundCues, generate, chapterThemes, musicFolder, audioConnectionId };
}

/** A pronoun choice nobody made yet: the picker starts blank. */
export const emptyPronouns = (): PronounChoice => ({
  preset: null,
  custom: { subject: "", object: "", possessive: "" },
});

export function emptyDraft(): SetupDraft {
  return {
    version: 1,
    step: "premise",
    reached: "premise",
    title: "",
    writingStyle: "",
    bannedPhrases: "",
    lorebookIds: [],
    premise: "",
    centralMystery: true,
    language: "English",
    protagonist: {
      mode: "persona",
      personaId: "",
      name: "",
      newName: "",
      age: "",
      pronouns: emptyPronouns(),
      traits: [],
      goal: "",
      quiz: { picks: {}, statements: {} },
      sheet: {},
      kinks: "",
      avatar: "",
      page: 0,
    },
    lis: [],
    content: normalizeContent(undefined),
    images: {
      connectionId: null,
      rating: normalizeImageRating(undefined),
      ask: false,
      expressions: true,
      style: "",
      styleProfileId: "",
    },
    connections: { narration: "", structured: "", chat: "", compress: "", imagePrompts: "" },
    messages: { daily: "0", squabbles: "0", invites: "0" },
    audio: setupAudioOf(undefined),
    imported: null,
  };
}

export function newLiKey(): string {
  return `li-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

// Reading a stored draft

const str = (value: unknown, max: number, fallback = "") =>
  typeof value === "string" ? value.slice(0, max) : fallback;
const bool = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);
const oneOf = <T extends string>(values: readonly T[], value: unknown, fallback: T): T =>
  typeof value === "string" && (values as readonly string[]).includes(value) ? (value as T) : fallback;

function readPronouns(value: unknown): PronounChoice {
  const row = isRecord(value) ? value : {};
  const custom = isRecord(row.custom) ? row.custom : {};
  const preset = row.preset;
  return {
    preset: preset === "she" || preset === "he" || preset === "they" || preset === "custom" ? preset : null,
    custom: {
      subject: str(custom.subject, PRONOUN_MAX),
      object: str(custom.object, PRONOUN_MAX),
      possessive: str(custom.possessive, PRONOUN_MAX),
    },
  };
}

function readLi(value: unknown): DraftLi[] {
  if (!isRecord(value)) return [];
  const source =
    value.source === "card" || value.source === "archetype" || value.source === "bible" ? value.source : null;
  if (!source) return [];
  // #2925: a Bibles file's love interest keeps his place in the file, which is imported again before he can be sent.
  const { index } = value;
  const filed = typeof index === "number" && Number.isInteger(index) && index >= 0 && index < LIS_MAX ? index : null;
  if (source === "bible" && filed === null) return [];
  const li: DraftLi = {
    key: str(value.key, 80) || newLiKey(),
    source,
    ...(source === "bible" && filed !== null ? { index: filed } : {}),
    cardId: str(value.cardId, 200),
    archetype: oneOf<ArchetypeId | "">(ARCHETYPE_IDS, value.archetype, ""),
    name: str(value.name, LI_NAME_MAX),
    avatarUrl: typeof value.avatarUrl === "string" ? value.avatarUrl : null,
    notes: str(value.notes, NOTES_MAX),
    pronouns: readPronouns(value.pronouns),
  };
  if (source === "card" ? !li.cardId : source === "archetype" && !li.archetype) return [];
  return [li];
}

/** The sheet as it was typed: each field cut to its cap, untrimmed, so a draft reads back as the player left it. */
function readSheet(value: unknown): McSheet {
  const row = isRecord(value) ? value : {};
  const sheet: McSheet = {};
  for (const field of MC_SHEET_FIELDS) {
    const text = str(row[field], sheetFieldMax(field));
    if (text) sheet[field] = text;
  }
  return sheet;
}

/**
 * A kept age: a valid one as its plain number ("00018" reads back as "18"), anything else as typed, so it still reads
 * as one to fix.
 */
function keptAge(value: unknown): string {
  // The whole text is read first, so a long run of leading zeros never shortens a valid age before it is parsed.
  const age = typeof value === "string" ? ageOf(value) : undefined;
  if (typeof age === "number") return String(age);
  // Text that is no valid age stays as typed while it fits; a longer one is a damaged draft and is dropped, since
  // cutting it could leave a valid age the player never typed ("18.0000000001" cut to "18.000000000").
  const typed = str(value, Number.POSITIVE_INFINITY);
  return typed.length <= AGE_TEXT_MAX ? typed : "";
}

/** A kept part of the quiz: a whole number (the quiz shows the nearest part it has), else the first. */
const readPage = (value: unknown) => (typeof value === "number" && Number.isInteger(value) ? value : 0);

/** A kept picture: a data URL of an image no longer than an upload may be, else none. */
const readAvatar = (value: unknown) =>
  typeof value === "string" && value.startsWith("data:image/") && value.length <= PLAYER_AVATAR_MAX_BYTES * 1.4
    ? value
    : "";

/** A stored draft in its full shape: each damaged field takes its default. */
export function readDraft(value: unknown): SetupDraft {
  const draft = emptyDraft();
  if (!isRecord(value) || value.version !== 1) return draft;
  const protagonist = isRecord(value.protagonist) ? value.protagonist : {};
  const images = isRecord(value.images) ? value.images : {};
  const connections = isRecord(value.connections) ? value.connections : {};
  const messages = isRecord(value.messages) ? value.messages : {};
  const step = oneOf(SETUP_STEPS, value.step, draft.step);
  const reached = oneOf(SETUP_STEPS, value.reached, step);
  // A draft saved before #2570 (its protagonist has no mode) asked You and Cast before Content: one that got no further
  // never opened Content, which now comes before them, so it reopens there and Next walks You and Cast again, filled in.
  const reopen = protagonist.mode === undefined && (reached === "protagonist" || reached === "cast");
  const content = normalizeContent(value.content);
  return {
    version: 1,
    step: reopen ? "content" : step,
    reached: reopen ? "content" : SETUP_STEPS[Math.max(SETUP_STEPS.indexOf(step), SETUP_STEPS.indexOf(reached))]!,
    title: str(value.title, TITLE_MAX),
    writingStyle: typeof value.writingStyle === "string" ? value.writingStyle : "",
    bannedPhrases: str(value.bannedPhrases, OWN_BANNED_PHRASES_MAX),
    lorebookIds: (Array.isArray(value.lorebookIds) ? value.lorebookIds : []).filter(
      (id): id is string => typeof id === "string" && !!id && id.length <= 200,
    ),
    premise: str(value.premise, PREMISE_MAX),
    centralMystery: value.centralMystery !== false,
    language: str(value.language, LANGUAGE_MAX, draft.language),
    protagonist: {
      // A draft from before #2570 has no mode: it chose a persona. #2925: "bible" stays, and You asks for the file.
      mode: protagonist.mode === "quiz" || protagonist.mode === "bible" ? protagonist.mode : "persona",
      personaId: str(protagonist.personaId, 200),
      name: str(protagonist.name, 200),
      newName: str(protagonist.newName, MC_NAME_MAX),
      age: keptAge(protagonist.age),
      pronouns: readPronouns(protagonist.pronouns),
      traits: (Array.isArray(protagonist.traits) ? protagonist.traits : [])
        .filter((trait): trait is string => typeof trait === "string" && !!trait.trim())
        .map((trait) => trait.slice(0, TRAIT_MAX))
        .slice(0, TRAITS_MAX),
      goal: str(protagonist.goal, GOAL_MAX),
      quiz: normalizeMcQuiz(protagonist.quiz),
      sheet: readSheet(protagonist.sheet),
      // Kept only while Heat is NSFW, as withContent keeps them.
      kinks: intimacyOpen(content) ? str(protagonist.kinks, MC_KINKS_MAX) : "",
      avatar: readAvatar(protagonist.avatar),
      page: readPage(protagonist.page),
    },
    lis: (Array.isArray(value.lis) ? value.lis : []).flatMap(readLi).slice(0, LIS_MAX),
    content,
    images: {
      connectionId: typeof images.connectionId === "string" && images.connectionId ? images.connectionId : null,
      rating: normalizeImageRating(images.rating),
      ask: bool(images.ask, draft.images.ask),
      expressions: bool(images.expressions, draft.images.expressions),
      style: str(images.style, IMAGE_STYLE_MAX),
      styleProfileId: str(images.styleProfileId, 200),
    },
    connections: {
      narration: str(connections.narration, 200),
      structured: str(connections.structured, 200),
      chat: str(connections.chat, 200),
      compress: str(connections.compress, 200),
      imagePrompts: str(connections.imagePrompts, 200),
    },
    // A draft saved before #2424 has none: each starts at 0, as a story then did.
    messages: {
      daily: str(messages.daily, 3, draft.messages.daily),
      squabbles: str(messages.squabbles, 3, draft.messages.squabbles),
      invites: str(messages.invites, 3, draft.messages.invites),
    },
    // A draft saved before #2448 has none: everything starts off, as a story then did.
    audio: setupAudioOf(value.audio),
    imported: null,
  };
}

/** The draft with new content settings: the kinks typed under NSFW Heat go when Heat is SFW (never kept there). */
export function withContent(draft: SetupDraft, content: ContentSettings): SetupDraft {
  return intimacyOpen(content) || !draft.protagonist.kinks
    ? { ...draft, content }
    : { ...draft, content, protagonist: { ...draft.protagonist, kinks: "" } };
}

export function loadDraft(): SetupDraft | null {
  try {
    const stored = window.localStorage.getItem(SETUP_DRAFT_KEY);
    return stored ? readDraft(JSON.parse(stored)) : null;
  } catch {
    return null;
  }
}

export function saveDraft(draft: SetupDraft) {
  // #2925: an imported Bibles file is never kept (its portraits alone may be larger than the storage).
  const kept = { ...draft, imported: null };
  try {
    window.localStorage.setItem(SETUP_DRAFT_KEY, JSON.stringify(kept));
  } catch {
    // Storage may have no room for the picture: the rest of the draft is kept without it, and the wizard still holds
    // the picture until the tab closes.
    try {
      const withoutPicture = { ...kept, protagonist: { ...kept.protagonist, avatar: "" } };
      window.localStorage.setItem(SETUP_DRAFT_KEY, JSON.stringify(withoutPicture));
    } catch {
      // Not kept; the wizard still works until the tab closes.
    }
  }
}

export function clearDraft() {
  try {
    window.localStorage.removeItem(SETUP_DRAFT_KEY);
  } catch {
    // Nothing to clear.
  }
}

/**
 * True for a draft the player has not touched: nothing set but the step and the Engine's default story connection.
 * The wizard keeps none of these, so opening it and leaving leaves no draft behind.
 */
export function isBlankDraft(draft: SetupDraft): boolean {
  const blank = emptyDraft();
  const comparable = (value: SetupDraft) =>
    JSON.stringify({
      ...value,
      step: blank.step,
      reached: blank.reached,
      connections: { ...value.connections, narration: "" },
      // Never kept, so never compared (and its portraits never copied into text).
      imported: null,
    });
  return comparable(draft) === comparable(blank);
}

export function hasDraft(): boolean {
  try {
    return window.localStorage.getItem(SETUP_DRAFT_KEY) !== null;
  } catch {
    return false;
  }
}

/**
 * The draft without the persona or card love interests the Engine no longer has (deleted since the draft was kept), so
 * their steps ask again. A list that is null (loading, failed, or cut off) changes nothing; nothing missing returns the
 * same draft.
 */
export function dropMissingPicks(
  draft: SetupDraft,
  personas: readonly { id: string }[] | null,
  cards: readonly { id: string }[] | null,
): SetupDraft {
  const { personaId } = draft.protagonist;
  const personaGone = !!personas && !!personaId && !personas.some((persona) => persona.id === personaId);
  const lis = cards
    ? draft.lis.filter((li) => li.source !== "card" || cards.some((card) => card.id === li.cardId))
    : draft.lis;
  if (!personaGone && lis.length === draft.lis.length) return draft;
  return {
    ...draft,
    protagonist: personaGone ? { ...draft.protagonist, personaId: "", name: "" } : draft.protagonist,
    lis,
  };
}

// #2576: Create your bible's quiz, kept per story

/**
 * Where "Create your bible" (screens/CreatePlayerBible.tsx) keeps a story's quiz on this device until its bible is
 * written or the story is deleted here. A story deleted on another device leaves its entry, small and never read again
 * (run keys are never reused).
 */
export const bibleQuizKey = (runKey: string) => `otome-forge:bible-quiz:v1:${runKey}`;

/** What Create your bible keeps: the quiz and the sheet as typed, the name field, and the part the player is on. */
export interface KeptBibleQuiz {
  answers: McAnswers;
  name: string;
  page: number;
}

/**
 * A kept quiz, read as the wizard reads its draft: each damaged field takes its default (`name`: the story's own), and
 * the kinks only while the story's Heat is NSFW.
 */
export function readBibleQuiz(value: unknown, nsfw: boolean, name: string): KeptBibleQuiz {
  const row = isRecord(value) ? value : {};
  const answers = isRecord(row.answers) ? row.answers : {};
  return {
    answers: {
      quiz: normalizeMcQuiz(answers.quiz),
      sheet: readSheet(answers.sheet),
      age: keptAge(answers.age),
      kinks: nsfw ? str(answers.kinks, MC_KINKS_MAX) : "",
    },
    name: str(row.name, MC_NAME_MAX, name),
    page: readPage(row.page),
  };
}

export function loadBibleQuiz(runKey: string, nsfw: boolean, name: string): KeptBibleQuiz | null {
  try {
    const stored = window.localStorage.getItem(bibleQuizKey(runKey));
    return stored ? readBibleQuiz(JSON.parse(stored), nsfw, name) : null;
  } catch {
    return null;
  }
}

export function saveBibleQuiz(runKey: string, kept: KeptBibleQuiz) {
  try {
    window.localStorage.setItem(bibleQuizKey(runKey), JSON.stringify(kept));
  } catch {
    // Not kept; the dialog still holds the answers until the page closes.
  }
}

export function clearBibleQuiz(runKey: string) {
  try {
    window.localStorage.removeItem(bibleQuizKey(runKey));
  } catch {
    // Nothing to clear.
  }
}

// #2925: a Bibles file

/** The choice that picks these pronouns: their preset when they are one, else the custom set. */
export function pronounChoiceOf(pronouns: Pronouns): PronounChoice {
  const preset = (Object.keys(PRONOUN_PRESETS) as PronounPreset[]).find((key) => {
    const set = PRONOUN_PRESETS[key];
    return set.subject === pronouns.subject && set.object === pronouns.object && set.possessive === pronouns.possessive;
  });
  return preset
    ? { preset, custom: { subject: "", object: "", possessive: "" } }
    : { preset: "custom", custom: { ...pronouns } };
}

/**
 * Whether `file` is the one a kept draft took people from, imported again after setup reloaded: the draft holds no
 * file but someone from one, each love interest taken from it is at his place in this file under his name (once), and
 * a protagonist taken from it is in this file.
 */
function takenFrom(draft: SetupDraft, file: BibleFile): boolean {
  if (draft.imported) return false;
  const filed = draft.lis.filter((li) => li.source === "bible");
  if (!filed.length && draft.protagonist.mode !== "bible") return false;
  return (
    new Set(filed.map((li) => li.index)).size === filed.length &&
    filed.every((li) => file.lis[li.index ?? -1]?.name.slice(0, LI_NAME_MAX) === li.name) &&
    (draft.protagonist.mode !== "bible" || !!file.player)
  );
}

/**
 * The draft starting from an imported Bibles file: its love interests are the cast, in its order and with its pronouns,
 * and its protagonist, when it has one, is who the player plays. Each can still be changed in its step. The file a kept
 * draft took people from, imported again, keeps the cast and the protagonist as the player left them.
 */
export function withImportedBibles(draft: SetupDraft, file: BibleFile): SetupDraft {
  if (takenFrom(draft, file)) return { ...draft, imported: file };
  return {
    ...draft,
    imported: file,
    lis: file.lis.slice(0, LIS_MAX).map((li, index) => ({
      key: newLiKey(),
      source: "bible",
      index,
      cardId: "",
      archetype: "",
      name: li.name,
      avatarUrl: null,
      notes: "",
      pronouns: pronounChoiceOf(li.pronouns),
    })),
    protagonist: file.player
      ? { ...draft.protagonist, mode: "bible", pronouns: pronounChoiceOf(file.player.pronouns) }
      : draft.protagonist.mode === "bible"
        ? { ...draft.protagonist, mode: "persona" }
        : draft.protagonist,
  };
}

/** The draft without an imported Bibles file, nor anyone taken from it. */
export function withoutImportedBibles(draft: SetupDraft): SetupDraft {
  return {
    ...draft,
    imported: null,
    lis: draft.lis.filter((li) => li.source !== "bible"),
    protagonist: draft.protagonist.mode === "bible" ? { ...draft.protagonist, mode: "persona" } : draft.protagonist,
  };
}

/** The imported file's love interest a draft one is, or null for a card, an archetype or a file no longer held. */
export const importedLi = (draft: Pick<SetupDraft, "imported">, li: DraftLi) =>
  li.source === "bible" ? (draft.imported?.lis[li.index ?? -1] ?? null) : null;

// Checks and the request

/** The chosen pronouns, or null while none are chosen or a custom set is incomplete. */
export function resolvePronouns(choice: PronounChoice): Pronouns | null {
  if (!choice.preset) return null;
  if (choice.preset !== "custom") return { ...PRONOUN_PRESETS[choice.preset] };
  const custom = {
    subject: choice.custom.subject.trim(),
    object: choice.custom.object.trim(),
    possessive: choice.custom.possessive.trim(),
  };
  return custom.subject && custom.object && custom.possessive ? custom : null;
}

/**
 * A new protagonist's age as typed: undefined when blank (the model picks an adult age), null when it is not a whole
 * number from MIN_AGE to PLAYER_AGE_MAX. Protagonists are always adults.
 */
export function ageOf(text: string): number | undefined | null {
  if (!text.trim()) return undefined;
  const age = Number(text);
  return Number.isInteger(age) && age >= MIN_AGE && age <= PLAYER_AGE_MAX ? age : null;
}

/** The name the protagonist goes by: the one typed for someone new, the imported file's, else the chosen persona's. */
export const protagonistName = (draft: Pick<SetupDraft, "protagonist" | "imported">) =>
  draft.protagonist.mode === "quiz"
    ? draft.protagonist.newName.trim()
    : draft.protagonist.mode === "bible"
      ? (draft.imported?.player?.name ?? "")
      : draft.protagonist.name;

/** What still blocks a step, as one catalog key, or null when the step is complete. */
export function stepProblem(draft: SetupDraft, step: SetupStep, textConnections: number): string | null {
  switch (step) {
    case "premise":
      if (!draft.premise.trim()) return "ui.otomeForge.setup.needPremise";
      if (!draft.language.trim()) return "ui.otomeForge.setup.needLanguage";
      return null;
    case "protagonist":
      if (draft.protagonist.mode === "bible") {
        if (!draft.imported?.player) return "ui.otomeForge.setup.needBiblesFile";
        if (!resolvePronouns(draft.protagonist.pronouns)) return "ui.otomeForge.setup.needPronouns";
        return null;
      }
      if (draft.protagonist.mode === "quiz") {
        if (!draft.protagonist.newName.trim()) return "ui.otomeForge.setup.needName";
        if (!resolvePronouns(draft.protagonist.pronouns)) return "ui.otomeForge.setup.needPronouns";
        if (ageOf(draft.protagonist.age) === null) return "ui.otomeForge.setup.needAdultAge";
        return null;
      }
      if (!draft.protagonist.personaId) return "ui.otomeForge.setup.needPersona";
      if (!resolvePronouns(draft.protagonist.pronouns)) return "ui.otomeForge.setup.needPronouns";
      return null;
    case "cast":
      if (draft.lis.length < LIS_MIN) return "ui.otomeForge.setup.needCast";
      if (draft.lis.some((li) => li.source === "bible" && !importedLi(draft, li))) {
        return "ui.otomeForge.setup.needBiblesFile";
      }
      if (draft.lis.some((li) => li.source === "archetype" && !li.name.trim())) return "ui.otomeForge.setup.needLiName";
      if (draft.lis.some((li) => !resolvePronouns(li.pronouns))) return "ui.otomeForge.setup.needLiPronouns";
      return null;
    case "content":
      return null;
    case "connections":
      if (textConnections === 0) return "ui.otomeForge.setup.needTextConnection";
      if (!draft.connections.narration) return "ui.otomeForge.setup.needNarration";
      if (!messageNumbersOf(draft.messages)) return "ui.otomeForge.setup.needMessageNumbers";
      return null;
    case "review":
      for (const earlier of SETUP_STEPS) {
        if (earlier === "review") return null;
        const problem = stepProblem(draft, earlier, textConnections);
        if (problem) return problem;
      }
      return null;
  }
}

/**
 * The connections as POST /runs and Settings → Connections save them ("" for a job is Same as Story; `embeddings` ""
 * the built-in embedding model). A job keeps the connection picked for it, even the story's own, so a later change of
 * the story connection never turns it into Same as Story.
 */
export function savedConnections(form: DraftConnections, embeddings = ""): Connections {
  return {
    narration: form.narration,
    ...(form.structured ? { structured: form.structured } : {}),
    ...(form.chat ? { chat: form.chat } : {}),
    ...(form.compress ? { compress: form.compress } : {}),
    ...(form.imagePrompts ? { imagePrompts: form.imagePrompts } : {}),
    ...(form.videoPrompts ? { videoPrompts: form.videoPrompts } : {}),
    ...(embeddings ? { embeddings } : {}),
  };
}

/**
 * The POST /runs body. Call only once stepProblem(draft, "review") is null. Content and the image rating are sent as
 * chosen (custom limits trimmed, fixed limits as Lines), never quietly lowered: without the 18+ gate the server refuses
 * gated settings (403 `age-gate`) and the wizard says so, so the world made is the one the Review step showed.
 */
export function toSetupInput(draft: SetupDraft): SetupInput {
  const pronouns = (choice: PronounChoice) => resolvePronouns(choice) ?? { ...PRONOUN_PRESETS.they };
  const { protagonist } = draft;
  const content = enforceContent(draft.content, true);
  const age = ageOf(protagonist.age);
  // #2570: what either kind of protagonist sends. The kinks field is NSFW Heat's alone (the server drops it too).
  const shared = {
    pronouns: pronouns(protagonist.pronouns),
    traits: protagonist.traits.map((trait) => trait.trim()).filter(Boolean),
    goal: protagonist.goal.trim(),
    ...(intimacyOpen(content) && protagonist.kinks.trim() ? { kinks: protagonist.kinks.trim() } : {}),
  };
  // #2925: the imported file goes along whole when anyone is taken from it; the server reads it again.
  const filed = protagonist.mode === "bible" || draft.lis.some((li) => li.source === "bible");
  return {
    ...(draft.title.trim() ? { title: draft.title.trim() } : {}),
    ...(draft.writingStyle.trim() ? { writingStyle: draft.writingStyle.trim() } : {}),
    ...(draft.bannedPhrases.trim() ? { bannedPhrases: draft.bannedPhrases.trim() } : {}),
    ...(draft.lorebookIds.length ? { lorebookIds: [...draft.lorebookIds] } : {}),
    premise: draft.premise.trim(),
    ...(draft.centralMystery ? {} : { centralMystery: false }),
    language: draft.language.trim(),
    protagonist:
      protagonist.mode === "bible"
        ? { source: "bible", pronouns: shared.pronouns, traits: [], goal: "" }
        : protagonist.mode === "quiz"
          ? {
              source: "quiz",
              name: protagonist.newName.trim(),
              ...(age ? { age } : {}),
              quiz: normalizeMcQuiz(protagonist.quiz),
              sheet: normalizeMcSheet(protagonist.sheet),
              ...(protagonist.avatar ? { avatar: protagonist.avatar } : {}),
              ...shared,
            }
          : { source: "persona", personaId: protagonist.personaId, ...shared },
    lis: draft.lis.map((li) =>
      li.source === "bible"
        ? { source: "bible", index: li.index ?? 0, pronouns: pronouns(li.pronouns) }
        : li.source === "card"
          ? { source: "card", cardId: li.cardId, pronouns: pronouns(li.pronouns) }
          : {
              source: "archetype",
              archetype: li.archetype,
              name: li.name.trim(),
              pronouns: pronouns(li.pronouns),
              ...(li.notes.trim() ? { notes: li.notes.trim() } : {}),
            },
    ),
    content,
    images: { ...draft.images },
    connections: savedConnections(draft.connections),
    ...messageNumbersOf(draft.messages),
    audio: { ...draft.audio },
    ...(filed && draft.imported ? { bibles: draft.imported } : {}),
  };
}
