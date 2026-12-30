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

/** A question's first words ("Will you", "May I"), which name nobody called Will or May. */
const ASKING = /\b(?:will|may)\s+(?=(?:i|you|he|she|it|we|they|this|that|the|there)\b)/giu;
const lettersOf = (value: string): string[] => value.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

/**
 * #3150: `text` names `name` by its first core word, whole: as written, or with a capital letter in it ("WREN"). In
 * lowercase it is an ordinary word ("they will" for Will). A name with punctuation goes by its first part longer than
 * a letter ("Miss Mary-Jane" by Mary, "D'Angelo" by Angelo). ponytail: an inflected name slips by, and a name that is
 * also a word counts where a sentence starts with it; upgrade path: the writer marks who a line is about.
 */
export function mentionsPerson(text: string, name: string): boolean {
  const core = nameCore(name).flatMap(lettersOf);
  const key = core.find((part) => part.length > 1) ?? core[0];
  const first = lettersOf(name).find((word) => fold(word) === key) ?? lettersOf(name)[0];
  if (!first) return false;
  return lettersOf(text.replace(ASKING, " ")).some(
    (word) => word === first || (word !== word.toLowerCase() && fold(word) === fold(first)),
  );
}
