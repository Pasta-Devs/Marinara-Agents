// Otome Hearth: how a written name is matched to a person (S/art/cg.ts resolveCast, S/phone/replies.ts namedIn,
// S/story/side-cast.ts: side characters and their Engine cards)
// Re-exported from client/shared/names.ts so client voice/speaker matching and server card matching stay in lockstep.
import { fold, nameCore } from "../../../../client/src/features/otome-forge/shared/names.js";

export {
  ARTICLE_WORDS,
  BARE_HONORIFICS,
  TITLE_WORDS,
  coreOf,
  fold,
  nameCore,
  nameKey,
  nameWords,
} from "../../../../client/src/features/otome-forge/shared/names.js";

/** Letters of scripts that use no spaces, with kana's long-vowel mark ー (a letter of no script of its own). */
export const UNSPACED_LETTER = "\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Thai}\\u30FC";
/** Scripts written without spaces between words, where a name is found anywhere in the running text. */
export const UNSPACED = new RegExp(`[${UNSPACED_LETTER}]`, "u");
/** Korean spaces its words but attaches particles to a name (민이, 민은): a word start, then any ending. */
export const HANGUL = /\p{Script=Hangul}/u;

/** A question's first words ("Will you", "May I"), which name nobody called Will or May. */
const ASKING = /\b(?:will|may)\s+(?=(?:i|you|he|she|it|we|they|this|that|the|there)\b)/giu;
/** What follows a one-letter name (愛ちゃん, 민 씨): alone in running text the letter is an ordinary word. */
const AFTER_ONE_LETTER = "\\s?(?:ちゃん|くん|さん|君|様|씨|군|양)";
const NO_SPACES = new RegExp(`[${UNSPACED_LETTER}\\p{Script=Hangul}]+`, "gu");
const lettersOf = (value: string): string[] => value.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

/**
 * #3150: how often `text` names `name` by its first core word, whole: as written, or with a capital letter in it
 * ("WREN"). In lowercase it is an ordinary word ("they will" for Will), unless `anyCase`. A name with punctuation goes
 * by its first part longer than a letter ("Miss Mary-Jane" by Mary, "D'Angelo" by Angelo), and one in Han or Hangul by
 * its last word, since the family name comes first. In a script without spaces it is found in the running text
 * (ミナが), in Korean at a word's start (미나가), as in the prologue's check (S/story/prologue.ts). ponytail: an
 * inflected name, a full name written as one word (김미나 for 미나) and a one-letter name without 愛ちゃん's ending slip
 * by, and a name that is also a word counts where a sentence starts with it; upgrade path: the writer marks who a line
 * is about.
 */
export function mentionsOf(text: string, name: string, anyCase = false): number {
  const core = nameCore(name);
  const familyFirst = /[\p{Script=Han}\p{Script=Hangul}]/u.test(name);
  const parts = (familyFirst ? core.slice(-1) : core).flatMap(lettersOf);
  const key = parts.find((part) => part.length > 1) ?? parts[0];
  if (!key) return 0;
  if (UNSPACED.test(key) || HANGUL.test(key)) {
    const found = (pattern: string) => fold(text).match(new RegExp(pattern, "gu"))?.length ?? 0;
    const start = "(?<![\\p{L}\\p{M}\\p{N}])";
    if (key.length === 1) return found(`${start}${key}(?![\\p{L}\\p{M}\\p{N}])|${key}${AFTER_ONE_LETTER}`);
    if (HANGUL.test(key)) return found(start + key);
    // A katakana name ends where the katakana does: ミナ is not in カミナリ.
    const kana = "[\\p{Script=Katakana}\\u30FC]";
    return found(new RegExp(`^${kana}+$`, "u").test(key) ? `(?<!${kana})${key}(?!${kana})` : key);
  }
  const first = lettersOf(name).find((word) => fold(word) === key) ?? "";
  // A Latin-spelled name written against letters without spaces ends there ("Wrenが").
  return lettersOf(text.replace(ASKING, " ").replace(NO_SPACES, " ")).filter(
    (word) => word === first || ((anyCase || word !== word.toLowerCase()) && fold(word) === key),
  ).length;
}

/** #3150: whether `text` names `name` (mentionsOf). */
export const mentionsPerson = (text: string, name: string, anyCase = false) => mentionsOf(text, name, anyCase) > 0;
