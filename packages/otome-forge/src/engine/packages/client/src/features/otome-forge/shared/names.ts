// ──────────────────────────────────────────────
// Otome Forge: how a written name is matched to a person (shared by server side-cast/CG/phone matching and client
// speaker/voice matching).
// ──────────────────────────────────────────────

/** Leading articles stripped even when every remaining word is a title ("The Doctor" -> ["doctor"]). */
export const ARTICLE_WORDS: ReadonlySet<string> = new Set("the a an il la le el al".split(" "));

/** Unambiguous honorific prefixes and leading articles that never match a multi-word name by bare first word. */
export const BARE_HONORIFICS: ReadonlySet<string> = new Set(
  (
    "lord lady sir dame madam madame mister mr mrs ms miss dr doctor professor prof " +
    "monsieur mme mlle herr frau senor senora signor signora signorina " +
    "the a an il la le el al"
  ).split(" "),
);

/** Titles, honorifics and articles before (or inside) a name: "Lord Kai", "Madam Faruzan", "Il Dottore". */
export const TITLE_WORDS: ReadonlySet<string> = new Set(
  (
    "lord lady sir dame madam madame mister mr mrs ms miss dr doctor professor prof captain master mistress " +
    "prince princess king queen duke duchess count countess baron baroness marquis marquess viscount " +
    "emperor empress archduke archduchess general commander chief elder grandmaster headmaster director warden " +
    "archon harbinger saint sister brother father mother officer detective inspector sergeant lieutenant " +
    "colonel admiral mayor governor minister chancellor priest priestess bishop cardinal monsieur mme mlle " +
    "herr frau senor senora signor signora signorina shogun sensei " +
    "il la le the el al a an von van de di da"
  ).split(" "),
);
const HONORIFIC = /-(?:sama|san|kun|chan|dono|senpai|sensei|ssi|nim)$/u;

/**
 * Folded for matching: accents on Latin, Greek and Cyrillic letters dropped ("Inès" is "ines"), compatibility forms
 * unified, lower case. Marks in other scripts stay: a Devanagari vowel sign or a kana's dakuten makes another name.
 */
export const fold = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/([\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}])\p{M}+/gu, "$1")
    .normalize("NFKC")
    .toLowerCase();

/** A name's words, folded, without edge punctuation or an honorific suffix ("Kai-sama," is "kai"). A possessive stays. */
export const nameWords = (name: string) =>
  fold(name)
    .split(/\s+/u)
    .map((word) => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "").replace(HONORIFIC, ""))
    .filter(Boolean);

/**
 * The words that name the person: without titles and articles; when every word is a title or article ("The Doctor"),
 * drop only leading articles so "The Doctor" and "Doctor" share ["doctor"].
 */
export const coreOf = (words: readonly string[]) => {
  const core = words.filter((word) => !TITLE_WORDS.has(word));
  if (core.length) return core;
  const withoutArticles = words.filter((word) => !ARTICLE_WORDS.has(word));
  return withoutArticles.length ? withoutArticles : [...words];
};

/** A name's core words, folded: "Il Dottore" is ["dottore"], "Madam Faruzan" ["faruzan"], "The Doctor" ["doctor"]. */
export const nameCore = (name: string) => coreOf(nameWords(name));

/** One key per person: a name's core words, joined ("Lady Arlecchino" and "Arlecchino" are "arlecchino"). */
export const nameKey = (name: string) => nameCore(name).join(" ");
