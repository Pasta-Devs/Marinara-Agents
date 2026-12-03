// ──────────────────────────────────────────────
// Otome Hearth: the protagonist's quiz and sheet (#2570), what the server and the client share
// ──────────────────────────────────────────────
// A player who makes a new protagonist (instead of bringing an Engine persona) answers three parts, each of them
// optional but the name and the pronouns: pick-one questions, trait statements on the personality quiz's 1–5 scale
// (SH/quiz.ts), and a free-text sheet. The protagonist's bible is then written from them in one model call
// (S/setup/player-bible.ts, S/prompts.ts playerBibleMessages), and they reach no other prompt.
// Each `text` is English and goes to the model as it is; each `key` is the ui.otomeForge.* catalog key the client shows
// (tests/otome-forge-player-bible.regression.ts pins the English catalog to these texts). The traits are scored here,
// with no model call. An id is stored with a draft and with a story being made, so one is never reused or renamed.
import { isQuizScore, type QuizScore } from "./quiz";

/** The longest name a new protagonist takes, as a love interest's (C/screens/setup/draft.ts LI_NAME_MAX). */
export const MC_NAME_MAX = 60;

// ── Pick-one questions ──

export interface McPickOption {
  id: string;
  text: string;
  key: string;
}

/** A sentence the player finishes with one of its options ("When someone hurts you, you…" + "say so straight away"). */
export interface McPick {
  id: string;
  prompt: string;
  key: string;
  options: readonly McPickOption[];
}

const cap = (id: string) => id.charAt(0).toUpperCase() + id.slice(1);

function pick(id: string, prompt: string, options: ReadonlyArray<readonly [id: string, text: string]>): McPick {
  const key = `ui.otomeForge.mcQuiz.pick${cap(id)}`;
  return {
    id,
    prompt,
    key,
    options: options.map(([option, text]) => ({ id: option, text, key: `${key}${cap(option)}` })),
  };
}

export const MC_PICKS: readonly McPick[] = [
  pick("hurt", "When someone hurts you, you…", [
    ["say", "say so straight away"],
    ["quiet", "go quiet and pull back"],
    ["joke", "joke it off and stew later"],
    ["even", "get even"],
  ]),
  pick("gives", "You show love mostly through…", [
    ["words", "words"],
    ["touch", "touch"],
    ["acts", "doing things for them"],
    ["time", "time together"],
    ["gifts", "gifts"],
  ]),
  pick("wants", "You feel loved mostly through…", [
    ["words", "words"],
    ["touch", "touch"],
    ["acts", "things done for you"],
    ["time", "time together"],
    ["gifts", "gifts"],
  ]),
  pick("drawn", "When you want someone, you…", [
    ["flirt", "flirt openly"],
    ["tease", "tease and provoke them"],
    ["close", "stay close and hope they notice"],
    ["deny", "deny it, even to yourself"],
  ]),
  pick("fight", "In a fight you…", [
    ["loud", "raise your voice"],
    ["cold", "go cold and precise"],
    ["cry", "cry, then talk"],
    ["leave", "walk out and come back later"],
  ]),
  pick("fear", "What you fear most in love is…", [
    ["left", "being left"],
    ["controlled", "being controlled"],
    ["seen", "being truly seen"],
    ["burden", "being a burden"],
  ]),
  pick("trust", "You trust people…", [
    ["quickly", "quickly, and get burned"],
    ["slowly", "slowly, but for good"],
    ["testing", "only after testing them"],
    ["never", "almost never"],
  ]),
  pick("crisis", "When things go wrong, you…", [
    ["charge", "take charge"],
    ["lean", "look for someone to lean on"],
    ["jokes", "crack jokes"],
    ["alone", "shut down and fix it alone"],
  ]),
  pick("first", "What draws you to someone first is…", [
    ["kindness", "kindness"],
    ["confidence", "confidence"],
    ["wit", "wit"],
    ["danger", "a hint of danger"],
  ]),
  pick("bond", "With someone you love, you would rather…", [
    ["protected", "be protected"],
    ["protect", "protect them"],
    ["side", "stand side by side"],
    ["free", "be left free"],
  ]),
  pick("jealous", "When you are jealous, you…", [
    ["say", "say so"],
    ["quiet", "go quiet"],
    ["act", "act as if you don't care"],
    ["back", "make them jealous back"],
  ]),
  pick("comfort", "When you are low, you want…", [
    ["company", "company"],
    ["alone", "to be left alone"],
    ["distraction", "a distraction"],
    ["care", "to be taken care of"],
  ]),
];

// ── Traits and their statements ──

export const MC_TRAITS = ["social", "trust", "order", "judgement", "nerve", "temper"] as const;
export type McTrait = (typeof MC_TRAITS)[number];

/** A trait's two poles: a low score is the first, a high one the second. */
export interface McTraitPoles {
  first: string;
  second: string;
  firstKey: string;
  secondKey: string;
}

const poles = (trait: McTrait, first: string, second: string): McTraitPoles => ({
  first,
  second,
  firstKey: `ui.otomeForge.mcQuiz.trait${cap(trait)}First`,
  secondKey: `ui.otomeForge.mcQuiz.trait${cap(trait)}Second`,
});

export const MC_TRAIT_POLES: Record<McTrait, McTraitPoles> = {
  social: poles("social", "introverted", "extraverted"),
  trust: poles("trust", "guarded", "open"),
  order: poles("order", "planned", "spontaneous"),
  judgement: poles("judgement", "led by the head", "led by the heart"),
  nerve: poles("nerve", "cautious", "bold"),
  temper: poles("temper", "even-tempered", "fiery"),
};

export interface McStatement {
  id: string;
  trait: McTrait;
  /** Which pole agreeing leans toward. */
  toward: "first" | "second";
  text: string;
  key: string;
}

const statement = (trait: McTrait, n: number, toward: McStatement["toward"], text: string): McStatement => ({
  id: `${trait}${n}`,
  trait,
  toward,
  text,
  key: `ui.otomeForge.mcQuiz.statement${cap(trait)}${n}`,
});

/** The statements in the order they are asked: mixed, never grouped by trait, so the traits are not obvious. */
export const MC_STATEMENTS: readonly McStatement[] = [
  statement("social", 1, "first", "A night in with one person beats a party."),
  statement("nerve", 1, "second", "I will take the risk and deal with what follows."),
  statement("trust", 1, "second", "I tell people how I feel, even when it is risky."),
  statement("temper", 1, "second", "My feelings show on my face, whether I like it or not."),
  statement("order", 1, "first", "I like to know the plan before I leave the house."),
  statement("judgement", 1, "first", "When I decide something, the facts weigh more than the feelings."),
  statement("trust", 2, "first", "It takes me a long time to let someone in."),
  statement("social", 2, "second", "I get restless when I have been alone too long."),
  statement("temper", 2, "first", "It takes a lot to make me lose my temper."),
  statement("judgement", 2, "second", "I would rather be kind than right."),
  statement("nerve", 2, "first", "I think about what could go wrong before I act."),
  statement("order", 2, "second", "The best nights are the ones nobody planned."),
  statement("judgement", 3, "second", "I can tell what someone feels before they say it."),
  statement("social", 3, "second", "I think out loud; talking is how I work things through."),
  statement("order", 3, "second", "I change my mind at the last minute, and I am fine with that."),
  statement("nerve", 3, "second", "I am usually the one who makes the first move."),
  statement("trust", 3, "second", "I assume people mean well until they prove otherwise."),
  statement("temper", 3, "second", "When I am angry, everyone in the room knows."),
  statement("order", 4, "first", "An unfinished task nags at me until it is done."),
  statement("trust", 4, "first", "I keep my real worries to myself."),
  statement("nerve", 4, "first", "I would rather wait and see than jump in."),
  statement("social", 4, "first", "After a long day with people, I need quiet to feel like myself again."),
  statement("temper", 4, "first", "I stay calm when others panic."),
  statement("judgement", 4, "first", "In an argument, I want to win it."),
];

// ── The answers ──

/** What the player answered: a pick's option by the pick's id, a statement's 1–5 by the statement's id. */
export interface McQuizAnswers {
  picks: Record<string, string>;
  statements: Record<string, QuizScore>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

/** The answers that name a question and an answer it has; anything else (an older draft, a hand edit) is dropped. */
export function normalizeMcQuiz(data: unknown): McQuizAnswers {
  const raw = isRecord(data) ? data : {};
  const rawPicks = isRecord(raw.picks) ? raw.picks : {};
  const rawStatements = isRecord(raw.statements) ? raw.statements : {};
  const picks: McQuizAnswers["picks"] = {};
  for (const { id, options } of MC_PICKS) {
    const option = rawPicks[id];
    if (typeof option === "string" && options.some((candidate) => candidate.id === option)) picks[id] = option;
  }
  const statements: McQuizAnswers["statements"] = {};
  for (const { id } of MC_STATEMENTS) {
    const score = rawStatements[id];
    if (isQuizScore(score)) statements[id] = score;
  }
  return { picks, statements };
}

// ── Scoring ──

/**
 * Each trait from 1 (wholly its first pole) to 5 (wholly its second): the mean, over the statements answered, of the
 * answer when agreeing leans to the second pole, else of 6 minus it. Null for a trait with no statement answered.
 */
export function traitScores(statements: McQuizAnswers["statements"]): Record<McTrait, number | null> {
  const sums = Object.fromEntries(MC_TRAITS.map((trait) => [trait, { sum: 0, count: 0 }])) as Record<
    McTrait,
    { sum: number; count: number }
  >;
  for (const { id, trait, toward } of MC_STATEMENTS) {
    const answer = statements[id];
    if (!isQuizScore(answer)) continue;
    sums[trait].sum += toward === "second" ? answer : 6 - answer;
    sums[trait].count += 1;
  }
  return Object.fromEntries(
    MC_TRAITS.map((trait) => [trait, sums[trait].count ? sums[trait].sum / sums[trait].count : null]),
  ) as Record<McTrait, number | null>;
}

export type McLeaning = "strong-first" | "first" | "balanced" | "second" | "strong-second";

/** Where a trait's score falls between its poles. */
export function traitLeaning(score: number): McLeaning {
  if (score <= 2.2) return "strong-first";
  if (score <= 2.8) return "first";
  if (score < 3.2) return "balanced";
  return score < 3.8 ? "second" : "strong-second";
}

// ── The sheet ──

/** The sheet's free-text fields, in the order they are asked and sent. */
export const MC_SHEET_FIELDS = [
  "appearance",
  "personality",
  "backstory",
  "traumas",
  "fears",
  "likes",
  "dislikes",
  "speech",
  "more",
] as const;
export type McSheetField = (typeof MC_SHEET_FIELDS)[number];

/** What the player typed, each field trimmed; one left blank is absent, and the model fills it. */
export type McSheet = Partial<Record<McSheetField, string>>;

export const MC_SHEET_MAX = 1000;
export const MC_BACKSTORY_MAX = 3000;
/** "Kinks and turn-ons": one free-text field, asked, sent and stored only under NSFW Heat. */
export const MC_KINKS_MAX = 1000;

export const sheetFieldMax = (field: McSheetField) => (field === "backstory" ? MC_BACKSTORY_MAX : MC_SHEET_MAX);

/** The sheet as it is sent and stored: each field trimmed and no longer than its cap, the blank ones left out. */
export function normalizeMcSheet(data: unknown): McSheet {
  const raw = isRecord(data) ? data : {};
  const sheet: McSheet = {};
  for (const field of MC_SHEET_FIELDS) {
    const value = raw[field];
    const text = typeof value === "string" ? value.trim().slice(0, sheetFieldMax(field)) : "";
    if (text) sheet[field] = text;
  }
  return sheet;
}
