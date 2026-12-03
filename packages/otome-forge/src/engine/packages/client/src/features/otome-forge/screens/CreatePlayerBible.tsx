// ──────────────────────────────────────────────
// Otome Hearth: "Create your bible" (#2570), for a story whose protagonist has none yet (one made before 0.54.0)
// ──────────────────────────────────────────────
// The empty bible, with Create your bible under it. Its dialog offers From my persona (one tap) or Take the quiz (the
// wizard's quiz and sheet, screens/setup/McQuiz.tsx, after a first part with their name); either is one call (POST
// /runs/:run/player/bible), which is given the story's world. The story keeps the protagonist's pronouns, and their
// name unless the quiz gives a new one. While the call runs the dialog stays, saying so; a failure is said in an alert
// and the answers stay for another try. Once the bible is saved the run view carries it, so this block leaves, and
// `onCreated` lets the caller show the bible.
// #2576: the answers, the name field and the part the player is on are kept on this device for the story as they
// answer (screens/setup/draft.ts bibleQuizKey), so a tap outside the dialog, Escape or a reload loses none of them:
// the dialog opens again on the quiz, at that part. They go once a bible is written, either way.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { BookUser, Sparkles } from "lucide-react";
import { useOtomeApi } from "../api";
import { Dialog } from "../components/Dialog";
import { patchRun, runQueryKey } from "../hooks/use-run";
import type { PlayerBible, PlayerBibleRequest, RunView } from "../shared/api-types";
import { intimacyOpen } from "../shared/content";
import { MC_NAME_MAX, normalizeMcQuiz, normalizeMcSheet } from "../shared/mc-quiz";
import { ageOf, clearBibleQuiz, loadBibleQuiz, saveBibleQuiz } from "./setup/draft";
import { McQuiz, emptyMcAnswers, mcQuizLastPart, type McAnswers } from "./setup/McQuiz";
import { TextField } from "./setup/parts";

/** What `error` holds when the sheet has no adult age (any other failure is kept as it was thrown, #2594). */
const NEED_ADULT_AGE = Symbol("need adult age");

interface PlayerBibleEmptyProps {
  runKey: string;
  view: RunView;
  /** The bible was written and is in the run view. */
  onCreated?: () => void;
}

export function PlayerBibleEmpty({ runKey, view, onCreated }: PlayerBibleEmptyProps) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const nsfw = intimacyOpen(view.world.content);
  // A quiz kept from before (the dialog closed, or the page reloaded) opens again where it was left. Read once, so
  // callers key this by runKey: another story gets its own instance and never inherits these answers.
  const [kept] = useState(() => loadBibleQuiz(runKey, nsfw, view.player.name));
  const [quizzing, setQuizzing] = useState(kept !== null);
  const [answers, setAnswers] = useState<McAnswers>(() => kept?.answers ?? emptyMcAnswers());
  // The quiz's first part: the name the story has, which the player may change.
  const [name, setName] = useState(kept?.name ?? view.player.name);
  const [page, setPage] = useState(kept?.page ?? 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // A protagonist with neither a persona nor its saved text has nothing a persona bible could be written from.
  const hasPersona = !!view.player.personaId || !!view.player.about?.trim();
  const age = ageOf(answers.age);

  // Kept as the player answers; nothing answered, the name as the story has it and the first part keep nothing. The
  // kinks are kept only while Heat is NSFW, as the wizard keeps them.
  const storyName = view.player.name;
  useEffect(() => {
    const blank = JSON.stringify(answers) === JSON.stringify(emptyMcAnswers());
    if (blank && name === storyName && page === 0) clearBibleQuiz(runKey);
    else saveBibleQuiz(runKey, { answers: nsfw ? answers : { ...answers, kinks: "" }, name, page });
  }, [answers, name, nsfw, page, runKey, storyName]);

  // Closing keeps everything: the dialog opens again as it was left.
  const close = () => {
    if (busy) return;
    setOpen(false);
    setError(null);
  };

  const write = async (request: PlayerBibleRequest) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { bible } = await otome.post<{ bible: PlayerBible }>(`/runs/${encodeURIComponent(runKey)}/player/bible`, {
        ...request,
      });
      patchRun(queryClient, runKey, (current) => ({
        ...current,
        player: {
          ...current.player,
          ...(request.source === "quiz"
            ? { origin: "quiz" as const, ...(request.name ? { name: request.name } : {}) }
            : {}),
          bible,
          bibleEdited: false,
          look: { ...bible.look },
        },
      }));
      clearBibleQuiz(runKey);
      setOpen(false);
      onCreated?.();
    } catch (failure) {
      setError(failure);
      // The story may have a bible this page has not seen yet (written from another tab): the view is read again.
      void queryClient.invalidateQueries({ queryKey: runQueryKey(runKey) });
    } finally {
      setBusy(false);
    }
  };

  const writeFromQuiz = () => {
    if (age === null) {
      // The age is on the sheet, the last part.
      setPage(mcQuizLastPart(true));
      setError(NEED_ADULT_AGE);
      return;
    }
    // A name left blank, or as it was, keeps the one the story has.
    const renamed = name.trim();
    void write({
      source: "quiz",
      ...(renamed && renamed !== view.player.name ? { name: renamed } : {}),
      ...(age ? { age } : {}),
      quiz: normalizeMcQuiz(answers.quiz),
      sheet: normalizeMcSheet(answers.sheet),
      ...(nsfw && answers.kinks.trim() ? { kinks: answers.kinks.trim() } : {}),
    });
  };

  return (
    <>
      <div className="of-empty">
        <BookUser size={22} strokeWidth={1.7} aria-hidden="true" />
        <p>{t("ui.otomeForge.setup.playerBibleEmpty")}</p>
        <button
          type="button"
          className="of-button of-button--quiet of-glass of-button--small"
          onClick={() => setOpen(true)}
        >
          <Sparkles size={14} strokeWidth={2} aria-hidden="true" />
          {t("ui.otomeForge.setup.playerBibleCreate")}
        </button>
      </div>
      {open ? (
        <Dialog
          title={t("ui.otomeForge.setup.playerBibleCreate")}
          wide
          onClose={busy ? undefined : close}
          actions={
            <>
              <button
                type="button"
                className="of-button of-button--quiet of-glass"
                aria-disabled={busy || undefined}
                onClick={() => {
                  if (busy) return;
                  if (quizzing) {
                    setQuizzing(false);
                    setError(null);
                  } else close();
                }}
              >
                {t(quizzing ? "ui.otomeForge.setup.back" : "ui.otomeForge.setup.bibleCancel")}
              </button>
              {quizzing ? (
                <button
                  type="button"
                  className="of-button of-button--primary"
                  aria-disabled={busy || undefined}
                  onClick={writeFromQuiz}
                >
                  <Sparkles className={busy ? "of-pulse" : undefined} size={16} strokeWidth={2} aria-hidden="true" />
                  {busy ? t("ui.otomeForge.setup.playerBibleWriting") : t("ui.otomeForge.setup.playerBibleWrite")}
                </button>
              ) : null}
            </>
          }
        >
          {quizzing ? (
            <McQuiz
              value={answers}
              onChange={(patch) => {
                setAnswers((current) => ({ ...current, ...patch }));
                setError(null);
              }}
              nsfw={nsfw}
              page={page}
              onPage={setPage}
              basics={
                <TextField
                  label={t("ui.otomeForge.mcQuiz.nameLabel")}
                  hint={t("ui.otomeForge.setup.playerBibleNameHint")}
                  placeholder={view.player.name}
                  max={MC_NAME_MAX}
                  value={name}
                  onChange={(next) => {
                    setName(next);
                    setError(null);
                  }}
                />
              }
              basicsHint={t("ui.otomeForge.setup.playerBibleQuizBasicsHint")}
              focusOnMount
            />
          ) : (
            <>
              <p className="of-body">{t("ui.otomeForge.setup.playerBibleCreateText")}</p>
              {hasPersona ? (
                <button
                  type="button"
                  className="of-button of-button--primary"
                  aria-disabled={busy || undefined}
                  onClick={() => void write({ source: "persona" })}
                >
                  <Sparkles className={busy ? "of-pulse" : undefined} size={16} strokeWidth={2} aria-hidden="true" />
                  {busy ? t("ui.otomeForge.setup.playerBibleWriting") : t("ui.otomeForge.setup.playerBibleFromPersona")}
                </button>
              ) : null}
              <button
                type="button"
                className={hasPersona ? "of-button of-button--quiet of-glass" : "of-button of-button--primary"}
                aria-disabled={busy || undefined}
                onClick={() => {
                  if (!busy) setQuizzing(true);
                }}
              >
                {t("ui.otomeForge.setup.playerBibleFromQuiz")}
              </button>
            </>
          )}
          <p className="of-hint">{t("ui.otomeForge.setup.playerBibleCost")}</p>
          <p className="of-visually-hidden" role="status">
            {busy ? t("ui.otomeForge.setup.playerBibleWritingStatus") : ""}
          </p>
          <div role="alert" className="of-live">
            {error ? (
              <p className="of-notice of-notice--error">
                {error === NEED_ADULT_AGE
                  ? t("ui.otomeForge.setup.needAdultAge")
                  : otome.errorMessage(error, "ui.otomeForge.setup.playerBibleFailed")}
              </p>
            ) : null}
          </div>
        </Dialog>
      ) : null}
    </>
  );
}
