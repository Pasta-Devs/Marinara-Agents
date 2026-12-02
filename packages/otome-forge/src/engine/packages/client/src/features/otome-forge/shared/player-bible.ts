// ──────────────────────────────────────────────
// Otome Hearth: the rules the protagonist's bible keeps (#2570), shared by the server and the bible editor
// ──────────────────────────────────────────────
// The server is the authority: S/schemas/player.ts (PlayerBibleSchema) and S/setup/player-bible.ts (checkPlayerBible)
// build on these and check every rule again. The editor checks the same rules before it saves, so the player sees
// which one an edit breaks. A protagonist is always an adult; a backstory may still tell of their school years.
import type { PlayerBible } from "./api-types";
import { MIN_AGE } from "./bible";
import { MC_SHEET_MAX } from "./mc-quiz";

export { MIN_AGE };
/** No protagonist is older than this: a typed age above it is a slip of the hand. */
export const PLAYER_AGE_MAX = 999;

/** How many lines each of the bible's lists holds, as [fewest, most]. */
export const PLAYER_BIBLE_LISTS = {
  temperament: [3, 6],
  traumas: [0, 5],
  fears: [0, 5],
  strengths: [1, 5],
  flaws: [1, 5],
  likes: [0, 8],
  dislikes: [0, 8],
  tics: [0, 5],
  samples: [1, 3],
} as const;
export type PlayerBibleList = keyof typeof PLAYER_BIBLE_LISTS;

/** The longest a prose field is (description, appearance, personality, backstory). */
export const PLAYER_BIBLE_TEXT_MAX = 4000;
/**
 * The longest a short field is: the goal, a line about love, the voice's register, a look line, one line of a list. As
 * long as a sheet field (SH/mc-quiz.ts MC_SHEET_MAX), so what the player typed under "How you talk" or "Old wounds"
 * fits one line whole when the model keeps it in the player's own words.
 */
export const PLAYER_BIBLE_LINE_MAX = MC_SHEET_MAX;

/** The most bytes an uploaded picture of the protagonist may have, once decoded (POST /runs/:run/player/avatar). */
export const PLAYER_AVATAR_MAX_BYTES = 2 * 1024 * 1024;

const PROSE = ["description", "appearance", "personality", "backstory"] as const;
const LOVE = ["gives", "wants", "whenDrawn", "whenHurt", "inConflict"] as const;

/** Each of the bible's lists by its name, wherever it sits. */
export function playerBibleLists(bible: PlayerBible): Record<PlayerBibleList, string[]> {
  const { temperament, traumas, fears, strengths, flaws, likes, dislikes } = bible;
  const { tics, samples } = bible.voice;
  return { temperament, traumas, fears, strengths, flaws, likes, dislikes, tics, samples };
}

/** The bible as it is saved: every text trimmed and each list's blank lines dropped. The rules are counted on this. */
export function cleanPlayerBible(bible: PlayerBible): PlayerBible {
  const lines = (value: readonly string[]) => value.map((line) => line.trim()).filter(Boolean);
  return {
    ...bible,
    description: bible.description.trim(),
    appearance: bible.appearance.trim(),
    personality: bible.personality.trim(),
    backstory: bible.backstory.trim(),
    goal: bible.goal.trim(),
    temperament: lines(bible.temperament),
    traumas: lines(bible.traumas),
    fears: lines(bible.fears),
    strengths: lines(bible.strengths),
    flaws: lines(bible.flaws),
    likes: lines(bible.likes),
    dislikes: lines(bible.dislikes),
    love: {
      gives: bible.love.gives.trim(),
      wants: bible.love.wants.trim(),
      whenDrawn: bible.love.whenDrawn.trim(),
      whenHurt: bible.love.whenHurt.trim(),
      inConflict: bible.love.inConflict.trim(),
    },
    voice: {
      register: bible.voice.register.trim(),
      tics: lines(bible.voice.tics),
      samples: lines(bible.voice.samples),
    },
    look: {
      identityLine: bible.look.identityLine.trim(),
      outfitLine: bible.look.outfitLine.trim(),
      presentation: bible.look.presentation,
    },
  };
}

/** The rule a bible breaks: its age, a list with too few or too many lines, or a text that is too long. */
export type PlayerBibleProblem = "age" | PlayerBibleList | "tooLong";

/** The first rule the bible breaks, with its lists counted as they are saved (blank lines dropped), or null. */
export function playerBibleProblem(bible: PlayerBible): PlayerBibleProblem | null {
  if (!Number.isInteger(bible.age) || bible.age < MIN_AGE || bible.age > PLAYER_AGE_MAX) return "age";
  const lists = playerBibleLists(bible);
  for (const list of Object.keys(PLAYER_BIBLE_LISTS) as PlayerBibleList[]) {
    const count = lists[list].filter((line) => line.trim()).length;
    const [fewest, most] = PLAYER_BIBLE_LISTS[list];
    if (count < fewest || count > most) return list;
  }
  const short = [
    bible.goal,
    bible.voice.register,
    bible.look.identityLine,
    bible.look.outfitLine,
    ...LOVE.map((field) => bible.love[field]),
    ...Object.values(lists).flat(),
  ];
  if (
    PROSE.some((field) => bible[field].length > PLAYER_BIBLE_TEXT_MAX) ||
    short.some((text) => text.length > PLAYER_BIBLE_LINE_MAX)
  ) {
    return "tooLong";
  }
  return null;
}
