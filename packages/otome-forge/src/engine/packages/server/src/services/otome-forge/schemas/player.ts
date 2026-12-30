// Otome Hearth: the `${R}:player` document (the protagonist, from an Engine persona or made new, with their bible)
// #2570: PlayerBibleSchema is the structural check for a bible the model wrote or the player edited (age 18 or over);
// S/setup/player-bible.ts's checkPlayerBible adds the rules counted on the whole bible (SH/player-bible.ts). A stored
// bible that fails either reads as none, so the story sends the persona's text again and offers to write a new one.
import { z, type ZodType } from "zod";
import { isRecord } from "@helper-kit/readers";
import type {
  Player,
  PlayerBible,
  PlayerCreation,
  PlayerView,
  PlayerVoice,
} from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { intimacyOpen, type ContentSettings } from "../../../../../client/src/features/otome-forge/shared/content.js";
import {
  MC_KINKS_MAX,
  type McSheetField,
  normalizeMcQuiz,
  normalizeMcSheet,
  sheetFieldMax,
} from "../../../../../client/src/features/otome-forge/shared/mc-quiz.js";
import {
  MIN_AGE,
  PLAYER_AGE_MAX,
  PLAYER_BIBLE_LINE_MAX,
  PLAYER_BIBLE_TEXT_MAX,
  playerBibleProblem,
} from "../../../../../client/src/features/otome-forge/shared/player-bible.js";
import { isPlayerSticker } from "../../../../../client/src/features/otome-forge/shared/stickers.js";
import { BASE_LOOK } from "../../../../../client/src/features/otome-forge/shared/wardrobe.js";
import {
  OUTFITS_MAX,
  OutfitSchema,
  PaintSchema,
  PronounsSchema,
  defaultPronouns,
  field,
  normalizeCutouts,
  normalizePaints,
  readFields,
  readWornOutfit,
  text,
  textList,
  validItems,
} from "./common.js";
import { IntimacySchema } from "./unit.js";

export const PLAYER_TRAITS_MAX = 5;
export const PLAYER_GOAL_MAX = 300;

const line = () => text(PLAYER_BIBLE_LINE_MAX);
// Up to four times what a list holds, so a reply that overshoots is trimmed by checkPlayerBible rather than refused.
const lines = () => textList(32, PLAYER_BIBLE_LINE_MAX);

const PLAYER_BIBLE_FIELDS: { [K in keyof PlayerBible]-?: ZodType<PlayerBible[K]> } = {
  age: z.number().int().min(MIN_AGE).max(PLAYER_AGE_MAX),
  description: text(PLAYER_BIBLE_TEXT_MAX),
  appearance: text(PLAYER_BIBLE_TEXT_MAX),
  personality: text(PLAYER_BIBLE_TEXT_MAX),
  temperament: lines(),
  backstory: text(PLAYER_BIBLE_TEXT_MAX),
  traumas: lines(),
  fears: lines(),
  strengths: lines(),
  flaws: lines(),
  likes: lines(),
  dislikes: lines(),
  goal: line(),
  love: z.object({ gives: line(), wants: line(), whenDrawn: line(), whenHurt: line(), inConflict: line() }),
  voice: z.object({ register: line(), tics: lines() }),
  look: z.object({ identityLine: line(), outfitLine: line(), presentation: z.enum(["man", "woman", "person"]) }),
  intimacy: IntimacySchema.optional(),
};

export const PlayerBibleSchema: ZodType<PlayerBible> = z.object(PLAYER_BIBLE_FIELDS);
/** Every top-level field the protagonist's bible may hold (#2689: what the story's own change to it may name). */
export const PLAYER_BIBLE_KEYS: readonly string[] = Object.keys(PLAYER_BIBLE_FIELDS);

/** A stored bible, whole and within its rules, or undefined: a damaged one reads as none. */
function normalizePlayerBible(data: unknown): PlayerBible | undefined {
  const parsed = PlayerBibleSchema.safeParse(data);
  return parsed.success && !playerBibleProblem(parsed.data) ? parsed.data : undefined;
}

// What the player gives for the bible call, as POST /runs and POST /runs/:run/player/bible take it

/** A new protagonist's age, when the player sets one: a whole number, 18 or more. */
export const PlayerAgeSchema = z.number().int().min(MIN_AGE).max(PLAYER_AGE_MAX);
/** "Kinks and turn-ons", the player's own words; the routes keep it only under NSFW Heat. */
export const KinksSchema = z.string().max(MC_KINKS_MAX);
// The two below are read on through normalizeMcQuiz and normalizeMcSheet (SH/mc-quiz.ts), which drop an answer that
// names no question (or no answer of its question) and a blank field. No transform here: parseBody's ZodType<T> reads
// one type for what goes in and what comes out.
/** The quiz's answers as they arrive. */
export const McQuizSchema = z.object({
  picks: z.record(z.string(), z.string()),
  statements: z.record(z.string(), z.number()),
});
const sheetText = (field: McSheetField) => z.string().max(sheetFieldMax(field)).optional();
/** The sheet's free text as it arrives, each field within its cap. */
export const McSheetSchema = z.object({
  appearance: sheetText("appearance"),
  personality: sheetText("personality"),
  backstory: sheetText("backstory"),
  traumas: sheetText("traumas"),
  fears: sheetText("fears"),
  likes: sheetText("likes"),
  dislikes: sheetText("dislikes"),
  speech: sheetText("speech"),
  more: sheetText("more"),
});

/** #3137: the voice picked for the protagonist, as POST /runs/:run/player/voice takes it and the document keeps it. */
export const PlayerVoiceSchema: ZodType<PlayerVoice> = z.union([
  z.strictObject({ silent: z.literal(true) }),
  z.strictObject({ id: z.string().trim().min(1).max(300), source: z.string().trim().min(1).max(300) }),
]);

/**
 * The protagonist as the client sees them: without what the player typed for the bible call, and with their bible's
 * intimacy block only while the story's Heat is NSFW (it stays stored, as a love interest's does when Heat is lowered).
 */
export function toPlayerView(player: Player, content: Pick<ContentSettings, "heat">): PlayerView {
  const { creation: _creation, ...view } = player;
  if (!view.bible?.intimacy || intimacyOpen(content)) return view;
  const { intimacy: _intimacy, ...bible } = view.bible;
  return { ...view, bible };
}

/** What the player gave for the bible call, each part read on its own; undefined when nothing is left. */
function normalizeCreation(data: unknown): PlayerCreation | undefined {
  if (!isRecord(data)) return undefined;
  const age = z.number().int().min(MIN_AGE).max(PLAYER_AGE_MAX).safeParse(data.age);
  const kinks = typeof data.kinks === "string" ? data.kinks.trim().slice(0, MC_KINKS_MAX) : "";
  const creation: PlayerCreation = {
    ...(age.success ? { age: age.data } : {}),
    ...(isRecord(data.quiz) ? { quiz: normalizeMcQuiz(data.quiz) } : {}),
    ...(isRecord(data.sheet) ? { sheet: normalizeMcSheet(data.sheet) } : {}),
    ...(kinks ? { kinks } : {}),
  };
  return Object.keys(creation).length ? creation : undefined;
}

const defaultPlayer = (): Player => ({
  personaId: "",
  name: "",
  pronouns: defaultPronouns(),
  traits: [],
  goal: "",
  look: { identityLine: "", outfitLine: "", presentation: "person" as const },
  outfits: [],
  cutouts: {},
  noticed: null,
});

/** What he noticed (P19). `look` is the outfit id she wore, or BASE_LOOK for her base look. */
const NoticedSchema = z.object({
  li: z.string().min(1).max(80),
  text: z.string().min(1).max(400),
  look: z.string().min(1).max(80),
  at: z.string(),
});

export function normalizePlayer(data: unknown): Player {
  const player = readFields<Player>(
    {
      personaId: z.string(),
      name: z.string(),
      pronouns: PronounsSchema,
      traits: (value) =>
        (Array.isArray(value) ? value : [])
          .filter((trait): trait is string => typeof trait === "string")
          .slice(0, PLAYER_TRAITS_MAX),
      goal: z.string(),
      about: z.string().optional(),
      // A persona's own appearance is kept whole as the identity line (the player wrote it). Read field by field so a
      // document written before `presentation` existed keeps its lines instead of falling back to a blank look.
      look: (value) => {
        const look = isRecord(value) ? value : {};
        return {
          identityLine: z.string().safeParse(look.identityLine).data ?? "",
          outfitLine: z.string().safeParse(look.outfitLine).data ?? "",
          presentation: look.presentation === "man" || look.presentation === "woman" ? look.presentation : "person",
        };
      },
      portrait: z.string().optional(),
      portraitRef: z.string().optional(),
      art: PaintSchema.optional(),
      outfits: (value) => validItems(OutfitSchema, value, OUTFITS_MAX),
      cutouts: normalizeCutouts,
      wornOutfit: z.string().optional(),
      noticed: NoticedSchema.nullable(),
      // #2044: absent until the phone first opens with images on (S/art/stickers.ts).
      stickers: (value) => (isRecord(value) ? normalizePaints(value, isPlayerSticker) : undefined),
      // Absent until GET /play is read with images on (S/art/kittens.ts).
      kitten: PaintSchema.optional(),
      // #2570: absent until the protagonist's bible is written; `creation` only until then.
      bible: normalizePlayerBible,
      bibleEdited: z.boolean().optional(),
      origin: z.enum(["persona", "quiz"]).optional(),
      creation: normalizeCreation,
      ttsVoice: PlayerVoiceSchema.optional(),
    },
    defaultPlayer,
    isRecord(data) ? data : undefined,
  );
  if (!player.stickers) delete player.stickers;
  if (!player.bible) delete player.bible;
  if (!player.creation) delete player.creation;
  const { wornOutfit: _worn, ...rest } = player;
  const worn = readWornOutfit(player.outfits, field(data, "wornOutfit"));
  // A line about a look she no longer wears is not shown (a later wear writes a new one).
  const noticed = player.noticed && player.noticed.look === (worn ?? BASE_LOOK) ? player.noticed : null;
  return worn ? { ...rest, noticed, wornOutfit: worn } : { ...rest, noticed };
}
