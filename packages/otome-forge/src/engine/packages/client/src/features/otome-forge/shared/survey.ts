// ──────────────────────────────────────────────
// Otome Hearth: the arc survey (0.51.0), what the server and the client share
// ──────────────────────────────────────────────
// Before the next arc is planned, the player may rate the arc just finished from 1 (poor) to 5 (great) and say what
// they liked, what they disliked and what the next arc should be more about. Every rating and answer is optional. The
// sex scenes' questions are asked only at explicit Heat and the dark side's only in Dark romance: the client shows by
// surveyAsks, and the server drops by it whatever the story does not ask (the client is never trusted). The survey
// travels in POST /runs/:run/arcs, reaches the arc planner's prompt and no other (S/prompts.ts arcPlanMessages), and is
// never stored.
import type { ContentSettings } from "./content";
import { isQuizScore } from "./quiz";

export const SURVEY_RATINGS = ["story", "characters", "plot", "romance", "sex", "dark"] as const;
export type SurveyRating = (typeof SURVEY_RATINGS)[number];

export const SURVEY_ANSWERS = ["liked", "disliked", "wants", "wantsSex", "wantsDark"] as const;
export type SurveyAnswer = (typeof SURVEY_ANSWERS)[number];

/** The most characters an open answer holds. */
export const SURVEY_ANSWER_MAX = 500;

/** Each rating a whole 1 to 5, each answer the player's own words; whatever was left empty is absent. */
export type ArcSurvey = Partial<Record<SurveyRating, number> & Record<SurveyAnswer, string>>;

type SurveyContent = Pick<ContentSettings, "heat" | "darkness">;

/** Whether the story asks `key`: the sex scenes' two at explicit Heat alone, the dark side's two in Dark romance alone. */
export const surveyAsks = (content: SurveyContent, key: SurveyRating | SurveyAnswer) =>
  key === "sex" || key === "wantsSex"
    ? content.heat === "explicit"
    : key === "dark" || key === "wantsDark"
      ? content.darkness === "dark"
      : true;

/**
 * The survey as it is sent and as the arc planner gets it: only what the story asks, each rating a whole 1 to 5, each
 * answer trimmed and no longer than SURVEY_ANSWER_MAX. Undefined when nothing is filled in, which is no survey.
 */
export function surveyOf(survey: ArcSurvey | undefined, content: SurveyContent): ArcSurvey | undefined {
  const kept: ArcSurvey = {};
  for (const key of SURVEY_RATINGS) {
    const rating = survey?.[key];
    if (isQuizScore(rating) && surveyAsks(content, key)) kept[key] = rating;
  }
  for (const key of SURVEY_ANSWERS) {
    const answer = (survey?.[key] ?? "").trim().slice(0, SURVEY_ANSWER_MAX);
    if (answer && surveyAsks(content, key)) kept[key] = answer;
  }
  return Object.keys(kept).length ? kept : undefined;
}
