// Otome Hearth: the Story screen. A rupture's banner first ("{name} is keeping {their} distance", with Make it right,
// which plans or opens the repair chapter), the open stories (every story open to play, one under another,
// each with Continue: the chapter being read, and what Wish, the Wardrobe, the Album and Messages opened, a date and a
// friend's hangout too; an older server's one chapter being read), the next main chapter ("Who walks with
// you this chapter?": pick a love interest, or No one to lead it yourself), each love interest's route (his next
// free chapter, open from an affection level
// and shut while a rupture is open, with his side of a big moment waiting under it: #2155), each one's affection (past
// level 10, prestige and the extra story it unlocks: #2025), and every chapter so far as a path of its scenes.
// #2156: a rupture he holds is his grievance with her: the banner and his route say how much space he still needs
// before Make it right opens, the Lead dialog says why he can't lead, and his affection shows as paused. Beside each
// one's route, "I'm upset with them" (asked first, then POST /routes/:li/upset; tapping it again takes it back).
// Planning a chapter is one model call with Cancel while it runs, with something to do meanwhile: the story so far to
// read while an arc is planned (#2040), the personality quiz while any other chapter is (#2174). A chapter already
// planned opens with none, and so does his side, which is written with no model call.
// Each way on at an arc's end first asks "How was that arc?" (SurveyDialog, SH/survey.ts): optional 1-to-5
// ratings and open answers about the arc just finished, which the next arc is planned from.
// #2591: End the Story, the epilogue and the ways on wait only while a main chapter is unfinished; a side story left
// open never holds them back.
// #2982: the next arc and main chapter are planned in the background (useStoryPlan): the Lead dialog closes while it
// plans, the Story screen says what is being planned, and a request lost to a locked phone or a closed app waits for
// what the server says instead of failing.
// #3107: so are a route or repair chapter, an extra, bond or friend's story and the ending (usePlanChapter): their window
// closes while they are planned, and this screen says which one is, or why it failed.
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookHeart,
  BookOpen,
  CalendarHeart,
  Check,
  Compass,
  Eye,
  Feather,
  Heart,
  HeartCrack,
  HeartHandshake,
  KeyRound,
  Lock,
  Phone,
  Repeat,
  RotateCcw,
  Sparkle,
  Sparkles,
  Star,
  Swords,
  X,
  type LucideIcon,
} from "lucide-react";
import { otomeErrorCode, routeError, useOtomeApi, type RequestBody } from "../../api";
import { Avatar } from "../../components/Avatar";
import { ChapterPaintCost, CostHint, usePaintsByItself } from "../../components/CostHint";
import { DeclinedPanel } from "../../components/DeclinedPanel";
import { Dialog } from "../../components/Dialog";
import { useCharacterOptions } from "../../hooks/use-engine-resources";
import { wardrobeQueryKey } from "../../hooks/use-items";
import {
  PLAN_POLL_MS,
  cancelStoryWork,
  planAfterLoss,
  runPath,
  storyQueryKey,
  useChapter,
  useStory,
} from "../../hooks/use-reader";
import { biblesQueryKey, runQueryKey, useRun } from "../../hooks/use-run";
import { accentOf, nameAccent } from "../../lib/accent";
import { emptyPronouns, resolvePronouns, type PronounChoice } from "../setup/draft";
import { Pills, PronounPicker, TextField } from "../setup/parts";
import { ARCHETYPES, ARCHETYPE_IDS } from "../../shared/archetypes";
import type {
  ArcChoice,
  ChapterView,
  LeadReason,
  PrestigeEntry,
  RepairEntry,
  RouteEntry,
  RunLiView,
  RunView,
  SideStoryKind,
  SideStoryPlan,
  BondEntry,
  OpenStoryEntry,
  StoryChapterEntry,
  StoryPlanView,
  StoryView,
} from "../../shared/api-types";
import {
  SOLO_PLAN_TARGET,
  hisSideLiOf,
  isSoloMain,
  routeLevelCap,
  stageRow,
  type HisSideEntry,
  type StageName,
} from "../../shared/arcs";
import {
  BOND_MAX_LEVEL,
  GRIEVANCE_CLEARED_AFFECTION,
  MAX_LEVEL,
  PRESTIGE_POINTS_PER_STORY,
  STARLIGHT_EARNINGS,
} from "../../shared/economy";
import { BOND_RANKS, bondStepOf } from "../../shared/bond";
import { QUIZ_SCALE } from "../../shared/quiz";
import {
  SURVEY_ANSWERS,
  SURVEY_ANSWER_MAX,
  SURVEY_RATINGS,
  surveyAsks,
  surveyOf,
  type ArcSurvey,
  type SurveyAnswer,
  type SurveyRating,
} from "../../shared/survey";
import { isLookKind, type ItemKind } from "../../shared/wish";
import { chapterEyebrowKey, chapterTitle } from "../reader/ReaderControls";
import { Friends } from "./Friends";
import { PersonalityQuiz } from "./PersonalityQuiz";

const STATE_KEYS: Record<StoryChapterEntry["state"], string> = {
  unplanned: "ui.otomeForge.story.stateUnplanned",
  "in-progress": "ui.otomeForge.story.stateInProgress",
  done: "ui.otomeForge.story.stateDone",
};

const REASON_KEYS: Record<LeadReason, string> = {
  "least-recent": "ui.otomeForge.story.reasonLeastRecent",
  "ripe-conflict": "ui.otomeForge.story.reasonRipeConflict",
};

/** Each stage's name (SH/arcs.ts STAGES): the mask a love interest wears gives way, stage by stage. */
const STAGE_NAME_KEYS: Record<StageName, string> = {
  mask: "ui.otomeForge.arcs.stageMask",
  crack: "ui.otomeForge.arcs.stageCrack",
  pull: "ui.otomeForge.arcs.stagePull",
  wound: "ui.otomeForge.arcs.stageWound",
  reckoning: "ui.otomeForge.arcs.stageReckoning",
  bond: "ui.otomeForge.arcs.stageBond",
};
export const stageNameKey = (stage: number) => STAGE_NAME_KEYS[stageRow(stage).name];

/** Main chapters are `main-<n>`; the list entry carries no number of its own. */
const mainNumber = (key: string) => Number(/^main-(\d+)$/u.exec(key)?.[1] ?? 0) || undefined;

interface StoryHomeProps {
  runKey: string;
  view: RunView;
  onOpenChapter: (key: string) => void;
  /** A date still open plays on the date screen, not in the reader. */
  onOpenDate: (key: string) => void;
}

export function StoryHome({ runKey, view, onOpenChapter, onOpenDate }: StoryHomeProps) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const queryClient = useQueryClient();
  const story = useStory(runKey);
  // The next chapter the Lead dialog is open for, kept as it was opened while its plan lands.
  const [choosing, setChoosing] = useState<NonNullable<StoryView["next"]> | null>(null);
  const [arcPlan, setArcPlan] = useState<ArcTarget | null>(null);
  const arcPlanning = usePlanChapter(runKey, story);
  // #3107: a story planned in the background opens by itself only while its window is still open.
  const { landed } = arcPlanning;
  useEffect(() => {
    if (!landed || !arcPlan) return;
    setArcPlan(null);
    onOpenChapter(landed);
  }, [arcPlan, landed, onOpenChapter]);
  // #2155: his side is written with no model call, so its Read shows the wait and the dialog opens only to say why it
  // did not open; once open it stays through a Retry (which then shows the wait in it), so focus never drops.
  const [sideDialog, setSideDialog] = useState<ArcTarget | null>(null);
  if (arcPlan?.kind === "side" && sideDialog !== arcPlan && (arcPlanning.failed || arcPlanning.stopped)) {
    setSideDialog(arcPlan);
  }
  // #2982: the next main chapter's plan, and the next arc's (ArcChoiceCard).
  const chapterPlan = useStoryPlan(runKey, "chapter", story.data?.next?.number ?? null, story, (number) => {
    // A plan whose request was lost landed while its dialog was open: it opens, as its answer would have opened it.
    if (!choosing) return;
    setChoosing(null);
    onOpenChapter(`main-${number}`);
  });
  // #2689: the arc that ended may have changed the cast's bibles, even when the plan after it failed, so Your cast, each
  // bible open to read and an alternate form's Wardrobe look are read again. Someone new gets their paint step on the
  // run's next read (S/setup/forge.ts forgeCast), painting by itself or waiting in Your cast.
  const castChanged = () => {
    void queryClient.invalidateQueries({ queryKey: runQueryKey(runKey) });
    void queryClient.invalidateQueries({ queryKey: biblesQueryKey(runKey) });
    void queryClient.invalidateQueries({ queryKey: wardrobeQueryKey(runKey) });
  };
  const arcChoice = story.data?.arcChoice;
  const arcPlanned = useStoryPlan(
    runKey,
    "arc",
    arcChoice ? (story.data?.arc?.number ?? 0) + 1 : null,
    story,
    castChanged,
  );

  const head = (
    <div className="of-page-head">
      <div className="of-emblem of-glass" aria-hidden="true">
        <BookHeart size={30} strokeWidth={1.6} />
      </div>
      <h1 className="of-title" tabIndex={-1}>
        {t("ui.otomeForge.common.screenStory")}
      </h1>
      {view.world.title ? <p className="of-subtitle">{view.world.title}</p> : null}
      <p className="of-hand">{t("ui.otomeForge.story.note")}</p>
    </div>
  );

  if (!story.data) {
    return (
      <div className="of-page">
        {head}
        {story.isError ? (
          <div className="of-panel of-panel--center of-card of-glass" role="alert">
            <p className="of-error">{otome.errorMessage(story.error)}</p>
            <button type="button" className="of-button of-button--quiet of-glass" onClick={() => void story.refetch()}>
              <RotateCcw size={16} strokeWidth={2} aria-hidden="true" />
              {t("ui.otomeForge.common.retry")}
            </button>
          </div>
        ) : (
          <div className="of-center" role="status">
            <Heart className="of-pulse" size={26} strokeWidth={1.6} fill="currentColor" aria-hidden="true" />
            <p className="of-body">{t("ui.otomeForge.story.loading")}</p>
          </div>
        )}
      </div>
    );
  }

  const { chapters, next } = story.data;
  const routes = Array.isArray(story.data.routes) ? story.data.routes : [];
  const repairs = Array.isArray(story.data.repairs) ? story.data.repairs : [];
  const prestige = Array.isArray(story.data.prestige) ? story.data.prestige : [];
  // Each love interest's bond rank whose story is waiting (POST /runs/:run/bond/:li opens it).
  const bond = Array.isArray(story.data.bond) ? story.data.bond : [];
  // #2156: each love interest whose grievance with her stands (his repair carries the space it waits for).
  const held = new Set(repairs.flatMap((repair) => (repair.space ? [repair.li] : [])));
  const sides = Array.isArray(story.data.hisSides) ? story.data.hisSides : [];
  // Every story open to play; null from an older server, which shows the one chapter being read instead.
  const open = Array.isArray(story.data.open) ? story.data.open : null;
  // A main chapter in progress is the one to continue; a route or repair chapter, and his side, has its own card.
  const mainReading = chapters.find((chapter) => chapter.state === "in-progress" && chapter.kind === "main") ?? null;
  const reading =
    mainReading ??
    chapters.find(
      (chapter) =>
        chapter.state === "in-progress" &&
        !routes.some((route) => route.next?.key === chapter.key) &&
        !repairs.some((repair) => repair.key === chapter.key) &&
        !hisSideLiOf(chapter.key),
    ) ??
    null;
  /** Opens a route or repair chapter that is already planned; plans it (one model call) otherwise. */
  // The ending and a friend's first make-up story have no key until planned: the planning id is never empty.
  const planArc = (target: ArcTarget) =>
    void arcPlanning.plan(
      target.kind === "side" ? target.key : sideStoryId(target.kind, target.li),
      arcPath(target),
      target.kind === "side" ? { arc: target.arc } : { background: true },
      (key) => {
        setArcPlan(null);
        onOpenChapter(key);
      },
    );
  const { running } = arcPlanning;
  const openArc = (target: ArcTarget) => {
    const planned = chapters.find((chapter) => chapter.key === target.key);
    if (planned) return onOpenChapter(planned.key);
    if (!running || target.kind === "side") {
      setArcPlan(target);
      planArc(target);
    } else if (running.kind === target.kind && (running.cast[0] ?? "") === target.li) {
      setArcPlan(target);
      arcPlanning.watch(running.id);
    } else setArcPlan({ ...target, waits: true });
  };
  return (
    <div className="of-page of-story">
      {head}
      {arcPlanning.background && !arcPlan ? (
        <SideStoryStatus
          view={view}
          plan={arcPlanning.background}
          onCancel={() => void arcPlanning.cancel()}
          onRetry={openArc}
          onDismiss={arcPlanning.dismiss}
        />
      ) : null}
      {repairs.map((repair) => (
        <RuptureBanner
          key={repair.li}
          repair={repair}
          view={view}
          entry={chapters.find((chapter) => chapter.key === repair.key) ?? null}
          onMakeItRight={() => openArc({ kind: "repair", li: repair.li, key: repair.key })}
        />
      ))}
      {story.data.arc ? (
        <p className="of-eyebrow of-story-arc" title={story.data.arc.label}>
          {t("ui.otomeForge.story.arcLine", {
            chapter: Math.min(story.data.arc.read + 1, story.data.arc.endsAt - story.data.arc.from + 1),
            total: story.data.arc.endsAt - story.data.arc.from + 1,
            label: story.data.arc.label,
          })}{" "}
          {/* #1983: a breathing arc says what it is (after a space, so the line wraps before it, centred). */}
          {story.data.arc.kind === "breathing" ? (
            <span className="of-badge of-badge--soft of-story-arc-kind">{t("ui.otomeForge.story.arcQuiet")}</span>
          ) : null}
        </p>
      ) : null}
      {open ? (
        <OpenStories
          runKey={runKey}
          entries={open}
          view={view}
          onOpen={(entry) => (entry.kind === "date" ? onOpenDate(entry.key) : onOpenChapter(entry.key))}
        />
      ) : reading ? (
        <ContinueCard runKey={runKey} entry={reading} view={view} onOpen={onOpenChapter} />
      ) : null}
      {/* #2591: only an unfinished main chapter holds the ending and the ways on back, as on the server
          (S/story/ending.ts nextEndingStep, startArc): a side story still open (a Wardrobe look's or an Album memory's,
          a bond or friend's story) waits in Open stories beside them. */}
      {story.data.ending ? (
        <EndingCard
          ending={story.data.ending}
          chapters={chapters}
          reading={!!mainReading}
          onEnd={() => openArc({ kind: "ending", li: "", key: "" })}
        />
      ) : null}
      {story.data.arcChoice && !mainReading ? (
        <ArcChoiceCard
          runKey={runKey}
          options={story.data.arcChoice}
          world={view.world}
          planned={arcPlanned}
          onPlanned={castChanged}
        />
      ) : null}
      {next ? (
        <section className="of-section of-glass of-story-next" aria-labelledby="of-story-next">
          <p className="of-eyebrow">{t("ui.otomeForge.story.chapterNumber", { number: next.number })}</p>
          <h2 id="of-story-next" className="of-section-title">
            {chapters.length ? t("ui.otomeForge.story.nextTitle") : t("ui.otomeForge.story.firstTitle")}
          </h2>
          {chapterPlan.planning ? (
            // #2982: planned in the background, the dialog closed or not.
            <>
              <div className="of-planning" role="status">
                <Heart className="of-pulse" size={22} strokeWidth={1.6} fill="currentColor" aria-hidden="true" />
                <p className="of-body">{chapterPlanningText(t, view, next.number, chapterPlan.planning)}</p>
                <p className="of-hint">{t("ui.otomeForge.story.planningLeave")}</p>
              </div>
              <button
                type="button"
                className="of-button of-button--quiet of-glass"
                onClick={() => void chapterPlan.cancel()}
              >
                <X size={16} strokeWidth={2} aria-hidden="true" />
                {t("ui.otomeForge.reader.cancel")}
              </button>
            </>
          ) : (
            <>
              <p className="of-body">{t("ui.otomeForge.story.nextText")}</p>
              {chapterPlan.failed && !choosing ? (
                <p className="of-notice of-notice--error">{otome.errorMessage(chapterPlan.failed.error)}</p>
              ) : null}
              <button type="button" className="of-button of-button--primary" onClick={() => setChoosing(next)}>
                <Sparkles size={16} strokeWidth={2} aria-hidden="true" />
                {t("ui.otomeForge.story.chooseLead")}
              </button>
            </>
          )}
        </section>
      ) : null}
      {!reading && !next && !routes.length && !repairs.length ? (
        <p className="of-empty of-glass">{t("ui.otomeForge.story.nothingNext")}</p>
      ) : null}
      {routes.length ? (
        <Routes
          runKey={runKey}
          routes={routes}
          repairs={repairs}
          view={view}
          chapters={chapters}
          onOpen={(route) => route.next && openArc({ kind: "route", li: route.li, key: route.next.key })}
          onMakeItRight={(li) => {
            const repair = repairs.find((item) => item.li === li);
            if (repair) openArc({ kind: "repair", li, key: repair.key });
          }}
          sides={sides}
          bondStories={bond}
          planning={arcPlanning.planning}
          onReadSide={(entry) => openArc({ kind: "side", li: entry.li, key: entry.key, arc: entry.arc })}
          ended={!!story.data.ending?.ended}
        />
      ) : null}
      <Affection
        lis={view.lis}
        held={held}
        images={view.world.images}
        prestige={prestige}
        onPrestige={(entry) => openArc({ kind: "prestige", li: entry.li, key: entry.key })}
        bondStories={bond}
        onBond={(entry) => openArc({ kind: "bond", li: entry.li, key: entry.key })}
      />
      <Friends
        runKey={runKey}
        view={view}
        block={story.data.friendBlock}
        entries={story.data.friendStories ?? []}
        ended={!!story.data.ending?.ended}
        onOpenArc={(target) => openArc(target)}
        onOpenChapter={onOpenChapter}
      />
      {chapters.length ? <ChapterList chapters={chapters} view={view} onOpen={onOpenChapter} /> : null}
      {arcPlan && (arcPlan.kind !== "side" || sideDialog === arcPlan) ? (
        <ArcPlanDialog
          view={view}
          target={arcPlan}
          planning={arcPlanning}
          onRetry={() => planArc(arcPlan)}
          onClose={() => {
            arcPlanning.close();
            setArcPlan(null);
          }}
        />
      ) : null}
      {choosing ? (
        <LeadDialog
          runKey={runKey}
          view={view}
          held={held}
          next={choosing}
          opensArc={!story.data.arc}
          planned={chapterPlan}
          onClose={() => {
            // A failure seen and closed is not shown again; the plan itself goes on.
            chapterPlan.dismiss();
            setChoosing(null);
          }}
          onPlanned={(key) => {
            setChoosing(null);
            onOpenChapter(key);
          }}
        />
      ) : null}
    </div>
  );
}

function ContinueCard({
  runKey,
  entry,
  view,
  onOpen,
}: {
  runKey: string;
  entry: StoryChapterEntry;
  view: RunView;
  onOpen: (key: string) => void;
}) {
  const { t } = useTranslation();
  // The chapter being read shows each scene's kind on its path.
  const detail = useChapter(runKey, entry.key);
  const lead = view.lis.find((li) => li.id === (entry.li ?? entry.lead)) ?? null;
  return (
    <section
      className="of-section of-glass of-story-continue"
      aria-labelledby="of-story-continue"
      style={lead ? ({ "--of-li-accent": accentOf(lead) } as CSSProperties) : undefined}
    >
      <p className="of-eyebrow">{t("ui.otomeForge.story.continueEyebrow")}</p>
      <div className="of-chapter-head">
        {lead ? <Avatar name={lead.name} url={lead.portrait} accent={accentOf(lead)} size={46} /> : null}
        <div className="of-chapter-heading">
          <p className="of-chapter-eyebrow">{eyebrow(t, entry, lead, view.friends)}</p>
          <h2 id="of-story-continue" className="of-chapter-title">
            {chapterTitle(t, entry, [...view.lis, ...(view.friends ?? [])])}
          </h2>
        </div>
      </div>
      <NodePath count={entry.nodes} read={entry.beatsRead} nodes={detail.data?.chapter.nodes} current />
      <button type="button" className="of-button of-button--primary" onClick={() => onOpen(entry.key)}>
        <BookOpen size={16} strokeWidth={2} aria-hidden="true" />
        {t("ui.otomeForge.story.continue")}
      </button>
    </section>
  );
}

/**
 * Where an item's own story came from, as its row in Open stories names it: a Memory, a Moment, or the Wardrobe
 * for a look's first wear.
 */
const itemSourceKey = (item: ItemKind) =>
  item === "memory5"
    ? "ui.otomeForge.wish.kindMemory"
    : item === "moment4"
      ? "ui.otomeForge.wish.kindMoment"
      : isLookKind(item)
        ? "ui.otomeForge.common.screenWardrobe"
        : null;

/**
 * Every story open to play (StoryView `open`), one under another, each with Continue: the first is the one to
 * go on with (a main chapter when one is being read), and shows each scene's kind on its path. Nothing when none is open.
 */
function OpenStories({
  runKey,
  entries,
  view,
  onOpen,
}: {
  runKey: string;
  entries: OpenStoryEntry[];
  view: RunView;
  onOpen: (entry: OpenStoryEntry) => void;
}) {
  const { t } = useTranslation();
  // As the one chapter being read did: only the first row asks for its scenes' kinds.
  const detail = useChapter(runKey, entries[0]?.key ?? null);
  if (!entries.length) return null;
  return (
    <section className="of-section of-glass" aria-labelledby="of-story-open">
      <h2 id="of-story-open" className="of-section-title">
        {t("ui.otomeForge.story.openTitle")}
      </h2>
      <ul className="of-chapters">
        {entries.map((entry, index) => {
          const lead = view.lis.find((li) => li.id === (entry.li ?? entry.lead)) ?? null;
          // A friend's own story has no Lead: it shows the friend it is about.
          const shown = lead ?? view.friends?.find((friend) => friend.id === entry.friendStory?.friends[0]) ?? null;
          const title = chapterTitle(t, entry, [...view.lis, ...(view.friends ?? [])]);
          const sourceKey = entry.item ? itemSourceKey(entry.item) : null;
          return (
            <li
              key={entry.key}
              className="of-chapter"
              data-state={entry.state}
              style={shown ? ({ "--of-li-accent": accentOf(shown) } as CSSProperties) : undefined}
            >
              <div className="of-chapter-head">
                {shown ? <Avatar name={shown.name} url={shown.portrait} accent={accentOf(shown)} size={34} /> : null}
                <div className="of-chapter-heading">
                  <p className="of-chapter-eyebrow">
                    {eyebrow(t, entry, lead, view.friends, sourceKey ? t(sourceKey) : undefined)}
                  </p>
                  <h3 className="of-chapter-title">{title}</h3>
                </div>
              </div>
              <NodePath
                count={entry.nodes}
                read={entry.beatsRead}
                nodes={index === 0 ? detail.data?.chapter.nodes : undefined}
                current
              />
              <button
                type="button"
                // The first keeps the size the one Continue had; the rest are the chapter list's quiet buttons.
                className={
                  index === 0 ? "of-button of-button--primary" : "of-button of-button--quiet of-glass of-button--small"
                }
                aria-label={`${t("ui.otomeForge.story.continue")}: ${title}`}
                onClick={() => onOpen(entry)}
              >
                <BookOpen size={index === 0 ? 16 : 14} strokeWidth={2} aria-hidden="true" />
                {t("ui.otomeForge.story.continue")}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** A chapter's eyebrow in a list; `source` names it instead of its kind (an item's own story, by its item). */
function eyebrow(
  t: ReturnType<typeof useTranslation>["t"],
  entry: StoryChapterEntry,
  lead: RunLiView | null,
  people: ReadonlyArray<Pick<RunLiView, "id" | "name">> = [],
  source?: string,
): string {
  const [key, values] = chapterEyebrowKey(
    {
      kind: entry.kind,
      number: mainNumber(entry.key),
      ...(entry.friendStory ? { friendStory: entry.friendStory } : {}),
      ...(entry.ending ? { ending: entry.ending } : {}),
    },
    people,
  );
  const kind = source ?? t(key, values);
  if (isSoloMain(entry)) return t("ui.otomeForge.story.youLead", { chapter: kind });
  return lead ? t("ui.otomeForge.story.withLead", { chapter: kind, name: lead.name }) : kind;
}

const NODE_ICONS: Record<string, LucideIcon> = {
  call: Phone,
  "read-him": Eye,
  date: CalendarHeart,
  confrontation: Swords,
  closer: HeartHandshake,
  cg: Star,
  gate: KeyRound,
};

/** A chapter's scenes as a path of stars: read, the one being read, and those ahead. Kinds show when known. */
function NodePath({
  count,
  read,
  nodes,
  current = false,
}: {
  count: number;
  read: number;
  nodes?: ChapterView["nodes"];
  current?: boolean;
}) {
  const { t } = useTranslation();
  const total = Math.max(count, nodes?.length ?? 0);
  if (!total) return null;
  const done = Math.min(read, total);
  return (
    <div className="of-path" role="img" aria-label={t("ui.otomeForge.story.pathLabel", { read: done, total })}>
      {Array.from({ length: total }, (_, index) => {
        const node = nodes?.[index];
        const Icon =
          node?.kind === "confrontation" || node?.kind === "closer"
            ? NODE_ICONS[node.kind]
            : node?.kind === "moment" && node.moment
              ? NODE_ICONS[node.moment]
              : node?.gate
                ? NODE_ICONS.gate
                : node?.cg
                  ? NODE_ICONS.cg
                  : null;
        const state = index < done ? "read" : index === done && current ? "current" : "ahead";
        return (
          <span key={index} className="of-path-node" data-state={state} data-kind={node?.kind ?? "beat"}>
            {Icon ? <Icon size={11} strokeWidth={2.2} /> : null}
          </span>
        );
      })}
    </div>
  );
}

/**
 * Each love interest's affection level (1–20, it only rises), as ten outer hearts for levels 1-10 and an inner heart in
 * each for a bond rank once his finale is read. At the last rank (#2025), prestige: three pips, progress toward
 * the next one, and a way to the extra story three of them unlock, while it waits to be written.
 */
function Affection({
  lis,
  held,
  images,
  prestige,
  onPrestige,
  bondStories,
  onBond,
}: {
  lis: RunLiView[];
  /** #2156: whose affection is paused while their grievance with her stands. */
  held: ReadonlySet<string>;
  images: RunView["world"]["images"];
  prestige: PrestigeEntry[];
  onPrestige: (entry: PrestigeEntry) => void;
  /** Each love interest's bond rank whose story waits. */
  bondStories: BondEntry[];
  onBond: (entry: BondEntry) => void;
}) {
  const { t } = useTranslation();
  return (
    <section className="of-section of-glass" aria-labelledby="of-story-affection">
      <h2 id="of-story-affection" className="of-section-title">
        {t("ui.otomeForge.story.affectionTitle")}
      </h2>
      <ul className="of-affection-list">
        {lis.map((li) => {
          const accent = accentOf(li);
          // Ten outer hearts for levels 1-10, and an inner heart in each for a bond rank once his finale is
          // read (rank 11 is the first inner heart), so the row shows both ladders at a glance.
          const level = Math.max(1, Math.min(BOND_MAX_LEVEL, li.level));
          const outer = Math.min(MAX_LEVEL, level);
          const waitsForRoute = level === routeLevelCap(li.stage);
          const bond = li.bond;
          const inner = bond ? Math.max(0, Math.min(BOND_RANKS.length, bond.level - MAX_LEVEL)) : 0;
          return (
            <li key={li.id} className="of-affection" style={{ "--of-li-accent": accent } as CSSProperties}>
              <Avatar name={li.name} url={li.portrait} accent={accent} size={38} />
              {/* Name and level share one line, so a long name never narrows the hearts. The level is his real one,
                  11 to 20 past his finale, not the ten outer hearts (it read "Level 10 · named"). */}
              <span className="of-affection-head">
                <span className="of-affection-name">{li.name}</span>
                <span className="of-affection-level" aria-hidden="true">
                  {t("ui.otomeForge.story.level", { level })}
                </span>
              </span>
              <span
                className="of-hearts"
                role="img"
                aria-label={
                  bond
                    ? t("ui.otomeForge.story.levelOfBond", {
                        name: li.name,
                        level: outer,
                        max: MAX_LEVEL,
                        bond: inner,
                        bondMax: BOND_RANKS.length,
                      })
                    : t("ui.otomeForge.story.levelOf", { name: li.name, level: outer, max: MAX_LEVEL })
                }
              >
                {Array.from({ length: MAX_LEVEL }, (_, index) => (
                  <span key={index} className="of-heart" data-on={index < outer} aria-hidden="true">
                    <Heart size={16} strokeWidth={1.8} fill={index < outer ? "currentColor" : "none"} />
                    {bond ? (
                      <Heart
                        className="of-heart-inner"
                        size={7}
                        strokeWidth={2.4}
                        // A reached rank shows the accent through its outline; one still to come is solid ink.
                        fill={index < inner ? "none" : "currentColor"}
                        data-inner-on={index < inner}
                      />
                    ) : null}
                  </span>
                ))}
              </span>
              {level === BOND_MAX_LEVEL && li.prestige ? (
                <span
                  className="of-affection-progress"
                  role="meter"
                  aria-label={t("ui.otomeForge.story.prestigeProgress", { name: li.name })}
                  aria-valuemin={0}
                  aria-valuemax={li.prestige.required}
                  aria-valuenow={li.prestige.current}
                  aria-valuetext={t("ui.otomeForge.story.prestigeProgressValue", {
                    current: li.prestige.current,
                    required: li.prestige.required,
                  })}
                >
                  {t("ui.otomeForge.story.affectionProgressCount", {
                    current: li.prestige.current,
                    required: li.prestige.required,
                  })}
                </span>
              ) : li.affectionProgress ? (
                <span
                  className="of-affection-progress"
                  role="meter"
                  aria-label={t("ui.otomeForge.story.affectionProgress", { name: li.name })}
                  aria-valuemin={0}
                  aria-valuemax={li.affectionProgress.required}
                  aria-valuenow={li.affectionProgress.current}
                  aria-valuetext={t("ui.otomeForge.story.affectionProgressValue", li.affectionProgress)}
                >
                  {t("ui.otomeForge.story.affectionProgressCount", li.affectionProgress)}
                </span>
              ) : null}
              {held.has(li.id) ? (
                <span className="of-affection-paused">{t("ui.otomeForge.story.affectionPaused")}</span>
              ) : waitsForRoute ? (
                <span className="of-affection-paused">{t("ui.otomeForge.story.affectionWaiting")}</span>
              ) : null}
              {li.bond && bondStories.some((entry) => entry.li === li.id) ? (
                <button
                  type="button"
                  className="of-button of-button--primary of-button--small of-bond-open"
                  onClick={() => {
                    const entry = bondStories.find((candidate) => candidate.li === li.id);
                    if (entry) onBond(entry);
                  }}
                >
                  <BookHeart size={14} strokeWidth={2} aria-hidden="true" />
                  {t("ui.otomeForge.story.bondOpen", { rank: li.bond.name })}
                </button>
              ) : null}
              {level === BOND_MAX_LEVEL && li.prestige ? (
                <PrestigeRow
                  li={li}
                  images={images}
                  entry={prestige.find((entry) => entry.li === li.id)}
                  onOpen={onPrestige}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
      <p className="of-hint">{t("ui.otomeForge.story.affectionHint")}</p>
      {lis.some((li) => li.prestige) ? <p className="of-hint">{t("ui.otomeForge.story.prestigeHint")}</p> : null}
    </section>
  );
}

/** "Prestige" and its pips, then "A new story with {{name}}" while an unlocked extra story waits to be written. */
function PrestigeRow({
  li,
  images,
  entry,
  onOpen,
}: {
  li: RunLiView;
  images: RunView["world"]["images"];
  entry: PrestigeEntry | undefined;
  onOpen: (entry: PrestigeEntry) => void;
}) {
  const { t } = useTranslation();
  const points = li.prestige?.points ?? 0;
  return (
    <div className="of-prestige">
      <span
        className="of-prestige-pips"
        role="img"
        aria-label={t("ui.otomeForge.story.prestigeOf", { name: li.name, points, max: PRESTIGE_POINTS_PER_STORY })}
      >
        <span aria-hidden="true">{t("ui.otomeForge.story.prestige")}</span>
        {Array.from({ length: PRESTIGE_POINTS_PER_STORY }, (_, index) => (
          <Star
            key={index}
            size={11}
            strokeWidth={2}
            fill={index < points ? "currentColor" : "none"}
            data-on={index < points}
            aria-hidden="true"
          />
        ))}
      </span>
      {entry ? (
        <>
          <button type="button" className="of-button of-button--primary of-button--small" onClick={() => onOpen(entry)}>
            <BookHeart size={14} strokeWidth={2} aria-hidden="true" />
            {t("ui.otomeForge.story.prestigeNew", { name: li.name })}
          </button>
          <p className="of-cost">
            <Feather size={14} strokeWidth={2} aria-hidden="true" />
            <span>{t("ui.otomeForge.arcs.planCost")}</span>
          </p>
          <ChapterPaintCost images={images} />
        </>
      ) : null}
    </div>
  );
}

function ChapterList({
  chapters,
  view,
  onOpen,
}: {
  chapters: StoryChapterEntry[];
  view: RunView;
  onOpen: (key: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <section className="of-section of-glass" aria-labelledby="of-story-chapters">
      <h2 id="of-story-chapters" className="of-section-title">
        {t("ui.otomeForge.story.chaptersTitle")}
      </h2>
      <ol className="of-chapters">
        {chapters.map((entry, index) => {
          const lead = view.lis.find((li) => li.id === (entry.li ?? entry.lead)) ?? null;
          const title = chapterTitle(t, entry, [...view.lis, ...(view.friends ?? [])]);
          const action =
            entry.state === "done"
              ? { key: "ui.otomeForge.story.replay", Icon: Repeat, primary: false }
              : entry.state === "in-progress"
                ? { key: "ui.otomeForge.story.continue", Icon: BookOpen, primary: true }
                : null;
          // #1983: a heading where a new arc's chapters begin, and where the ones from before arcs do. Only the
          // prologue and main chapters belong to an arc: route, repair and story chapters get no heading of their own
          // and never open a second "before the arcs" one (#1991).
          const inArc = entry.kind === "prologue" || entry.kind === "main";
          const previous = chapters
            .slice(0, index)
            .reverse()
            .find((other) => other.kind === "prologue" || other.kind === "main");
          const startsArc = inArc && (index === 0 || previous?.arc !== entry.arc);
          const heading = startsArc ? (
            <li key={`arc-${entry.arc ?? "none"}`} className="of-chapter-arc" aria-hidden="true">
              {entry.arc
                ? t("ui.otomeForge.story.arcHeading", { number: entry.arc })
                : t("ui.otomeForge.story.arcHeadingBefore")}
            </li>
          ) : null;
          return (
            <Fragment key={entry.key}>
              {heading}
              <li
                className="of-chapter"
                data-state={entry.state}
                style={lead ? ({ "--of-li-accent": accentOf(lead) } as CSSProperties) : undefined}
              >
                <div className="of-chapter-head">
                  {lead ? <Avatar name={lead.name} url={lead.portrait} accent={accentOf(lead)} size={34} /> : null}
                  <div className="of-chapter-heading">
                    <p className="of-chapter-eyebrow">{eyebrow(t, entry, lead, view.friends)}</p>
                    <h3 className="of-chapter-title">{title}</h3>
                  </div>
                  <span className="of-badge of-badge--soft">{t(STATE_KEYS[entry.state])}</span>
                </div>
                <NodePath count={entry.nodes} read={entry.beatsRead} current={entry.state === "in-progress"} />
                {action ? (
                  <button
                    type="button"
                    className={
                      action.primary
                        ? "of-button of-button--primary of-button--small"
                        : "of-button of-button--quiet of-glass of-button--small"
                    }
                    aria-label={`${t(action.key)}: ${title}`}
                    onClick={() => onOpen(entry.key)}
                  >
                    <action.Icon size={14} strokeWidth={2} aria-hidden="true" />
                    {t(action.key)}
                  </button>
                ) : null}
              </li>
            </Fragment>
          );
        })}
      </ol>
    </section>
  );
}

function chapterPlanningText(t: ReturnType<typeof useTranslation>["t"], view: RunView, number: number, target: string) {
  if (target === SOLO_PLAN_TARGET) return t("ui.otomeForge.story.planningSolo", { number });
  return t("ui.otomeForge.story.planning", { number, name: view.lis.find((li) => li.id === target)?.name ?? "" });
}

interface LeadDialogProps {
  runKey: string;
  view: RunView;
  /** #2156: who can't lead while their grievance with her stands (the server leaves them out of the candidates). */
  held: ReadonlySet<string>;
  next: NonNullable<StoryView["next"]>;
  /** No arc covers the next chapter yet (the story's first): the server plans the arc before the chapter. */
  opensArc: boolean;
  /** The chapter's plan (useStoryPlan), kept on the Story screen so it goes on when the dialog closes. */
  planned: StoryPlan;
  onClose: () => void;
  onPlanned: (key: string) => void;
}

/**
 * "Who walks with you this chapter?": picking a Lead plans the chapter (one model call, two when its arc is planned
 * first), with Cancel while it runs. #2982: it closes while the chapter plans, which goes on (the Story screen says
 * so); a plan that lands once it is closed waits there instead of opening by itself.
 */
function LeadDialog({ runKey, view, held, next, opensArc, planned, onClose, onPlanned }: LeadDialogProps) {
  const { t } = useTranslation();
  const soloId = useId();
  const actionRef = useRef<HTMLButtonElement>(null);
  const { planning, failed, stopped, cancel } = planned;
  useDialogFocus(actionRef, planning, failed);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  const candidates = next.candidates.flatMap((candidate) => {
    const li = view.lis.find((item) => item.id === candidate.li);
    return li ? [{ li, reason: candidate.reason }] : [];
  });

  const plan = async (target: string) => {
    const answer = await planned.plan<{ chapter: ChapterView }>(target, "/chapters/next", {
      lead: target === SOLO_PLAN_TARGET ? null : target,
    });
    if (answer && open.current) onPlanned(answer.chapter.key);
  };

  const costNote = opensArc ? "ui.otomeForge.story.planArcCostNote" : "ui.otomeForge.story.planCostNote";
  return (
    <Dialog
      wide
      title={t("ui.otomeForge.story.leadTitle")}
      onClose={onClose}
      actions={
        planning ? (
          // Cancel first: Shift+Tab from it still reaches the story so far.
          <>
            <button
              ref={actionRef}
              type="button"
              className="of-button of-button--quiet of-glass"
              onClick={() => void cancel()}
            >
              <X size={16} strokeWidth={2} aria-hidden="true" />
              {t("ui.otomeForge.reader.cancel")}
            </button>
            <button type="button" className="of-button of-button--quiet of-glass" onClick={onClose}>
              {t("ui.otomeForge.home.close")}
            </button>
          </>
        ) : (
          <button ref={actionRef} type="button" className="of-button of-button--quiet of-glass" onClick={onClose}>
            {t("ui.otomeForge.reader.notNow")}
          </button>
        )
      }
    >
      {planning ? (
        <>
          <div className="of-planning" role="status">
            <Heart className="of-pulse" size={28} strokeWidth={1.6} fill="currentColor" aria-hidden="true" />
            <p className="of-body">{chapterPlanningText(t, view, next.number, planning)}</p>
            <p className="of-hint">{t("ui.otomeForge.story.planningHint")}</p>
            <p className="of-hint">{t("ui.otomeForge.story.planningLeave")}</p>
          </div>
          {/* #2174: the story so far while an arc is planned too; otherwise the personality quiz. */}
          {opensArc ? <StorySoFar runKey={runKey} /> : <PersonalityQuiz runKey={runKey} lis={view.lis} />}
        </>
      ) : failed ? (
        <DeclinedPanel error={failed.error} run={view} job="structured" onRetry={() => void plan(failed.target)} />
      ) : (
        <>
          <p className="of-body">{t("ui.otomeForge.story.leadIntro", { number: next.number })}</p>
          <ul className="of-candidates">
            {candidates.map(({ li, reason }) => {
              const accent = accentOf(li);
              return (
                <li key={li.id}>
                  <button
                    type="button"
                    className="of-candidate of-glass"
                    style={{ "--of-li-accent": accent } as CSSProperties}
                    onClick={() => void plan(li.id)}
                  >
                    <Avatar name={li.name} url={li.portrait} accent={accent} size={58} className="of-avatar--hero" />
                    <span className="of-candidate-name">{li.name}</span>
                    <span className="of-candidate-level">
                      <Heart size={11} strokeWidth={2} fill="currentColor" aria-hidden="true" />
                      {t("ui.otomeForge.story.level", { level: li.level })}
                    </span>
                    <span className="of-candidate-reason">{t(REASON_KEYS[reason], { name: li.name })}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <button
            type="button"
            className="of-choice of-glass of-panel--center"
            aria-labelledby={soloId}
            aria-describedby={`${soloId}-hint ${soloId}-reward`}
            onClick={() => void plan(SOLO_PLAN_TARGET)}
          >
            <span className="of-choice-head">
              <Compass size={18} strokeWidth={1.8} aria-hidden="true" />
              <span className="of-choice-title" id={soloId}>
                {t("ui.otomeForge.story.noLead")}
              </span>
            </span>
            <span className="of-choice-text" id={`${soloId}-hint`}>
              {t("ui.otomeForge.story.noLeadHint")}
            </span>
            <span className="of-cost" id={`${soloId}-reward`}>
              <Sparkle size={14} strokeWidth={1.6} fill="currentColor" aria-hidden="true" />
              {t("ui.otomeForge.story.noLeadReward", { starlight: STARLIGHT_EARNINGS.soloBeat })}
            </span>
          </button>
          {view.lis
            .filter((li) => held.has(li.id) && !candidates.some((candidate) => candidate.li.id === li.id))
            .map((li) => (
              <p key={li.id} className="of-hint of-lead-held">
                <HeartCrack size={13} strokeWidth={2.2} aria-hidden="true" />
                <span>{t("ui.otomeForge.story.leadHeld", pronounValues(li))}</span>
              </p>
            ))}
          <p className="of-cost">
            <Feather size={14} strokeWidth={2} aria-hidden="true" />
            <span>
              {t("ui.otomeForge.story.planCost")}
              <span className="of-cost-note"> · {t(costNote)}</span>
            </span>
          </p>
          <ChapterPaintCost images={view.world.images} />
          {stopped ? (
            <p className="of-hint" role="status">
              {t("ui.otomeForge.story.planStopped")}
            </p>
          ) : null}
        </>
      )}
    </Dialog>
  );
}

// Planning a chapter (routes, repairs and the other stories; #2982: the Lead dialog's is useStoryPlan)

/**
 * "What happened so far…" (#2040): the story's running summary (the memory's saved overview, as written) to read while
 * an arc is planned (#2174: the next arc, or a chapter that opens one; any other chapter's wait has the personality
 * quiz). Read afresh on each wait and never kept; nothing shows before the first summary, or when it
 * cannot be read. It scrolls on its own (a named, tabbable region, as the backlog's list is) under the planning status,
 * outside its live region, so the long text is never announced as status.
 */
function StorySoFar({ runKey }: { runKey: string }) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const titleId = useId();
  const { data: paragraphs } = useQuery({
    queryKey: ["otome-forge", "memory-overview", runKey],
    queryFn: async () => (await otome.get<{ paragraphs: string[] }>(`${runPath(runKey)}/memory/overview`)).paragraphs,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  if (!paragraphs?.length) return null;
  return (
    <div className="of-so-far">
      <h3 id={titleId} className="of-eyebrow">
        {t("ui.otomeForge.story.soFarTitle")}
      </h3>
      <div className="of-so-far-text" role="region" aria-labelledby={titleId} tabIndex={0}>
        {paragraphs.map((text, index) => (
          <p key={index}>{text}</p>
        ))}
      </div>
    </div>
  );
}

/**
 * Plans a chapter: one model call at a time, with Cancel (the server stops the write; the request is dropped). A
 * second press while one runs does nothing. The story list is refreshed once the plan lands.
 */
/**
 * The end of an arc (#1983): three ways on, each explained, and the cost before the tap. Breathing room and the
 * story going on plan the next arc; someone new first writes them, then the arc that brings them in. Each way
 * first asks how the arc just finished was (SurveyDialog), and the answers go with the request that plans the next.
 */
/**
 * #2459: End the Story. Once every love interest stands at level 20 it is offered (never forced); its confirmation says
 * what follows: a finale that settles what is still open and ends happily, then an epilogue some time later, after
 * which the story only opens to look at. Once the finale is read, the epilogue waits here; once that is read, The End.
 */
function EndingCard({
  ending,
  chapters,
  reading,
  onEnd,
}: {
  ending: NonNullable<StoryView["ending"]>;
  chapters: readonly StoryChapterEntry[];
  /** A main chapter is unfinished (the server's finale waits for it); an open side story holds back neither (#2591). */
  reading: boolean;
  onEnd: () => void;
}) {
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);
  const finaleDone = !!ending.finale && chapters.some((entry) => entry.key === ending.finale && entry.state === "done");
  if (ending.ended) {
    return (
      <section className="of-section of-glass of-story-ending" aria-labelledby="of-story-ending">
        <h2 id="of-story-ending" className="of-section-title">
          {t("ui.otomeForge.ending.endTitle")}
        </h2>
        <p className="of-body">{t("ui.otomeForge.ending.endText")}</p>
      </section>
    );
  }
  if (finaleDone && !ending.epilogue && !reading) {
    return (
      <section className="of-section of-glass of-story-ending" aria-labelledby="of-story-ending">
        <h2 id="of-story-ending" className="of-section-title">
          {t("ui.otomeForge.ending.epilogueTitle")}
        </h2>
        <p className="of-body">{t("ui.otomeForge.ending.epilogueText")}</p>
        <button type="button" className="of-button of-button--primary" onClick={onEnd}>
          <BookHeart size={16} strokeWidth={2} aria-hidden="true" />
          {t("ui.otomeForge.ending.epilogueOpen")}
        </button>
      </section>
    );
  }
  if (!ending.offered) return null;
  return (
    <section className="of-section of-glass of-story-ending" aria-labelledby="of-story-ending">
      <h2 id="of-story-ending" className="of-section-title">
        {t("ui.otomeForge.ending.offerTitle")}
      </h2>
      <p className="of-body">{t("ui.otomeForge.ending.offerText")}</p>
      {reading ? (
        <p className="of-hint">{t("ui.otomeForge.ending.offerReading")}</p>
      ) : (
        <button type="button" className="of-button of-button--quiet of-glass" onClick={() => setAsking(true)}>
          <BookHeart size={16} strokeWidth={2} aria-hidden="true" />
          {t("ui.otomeForge.ending.offerButton")}
        </button>
      )}
      {asking ? (
        <Dialog
          title={t("ui.otomeForge.ending.confirmTitle")}
          onClose={() => setAsking(false)}
          actions={
            <>
              <button
                type="button"
                className="of-button of-button--primary"
                onClick={() => {
                  setAsking(false);
                  onEnd();
                }}
              >
                {t("ui.otomeForge.ending.confirm")}
              </button>
              <button type="button" className="of-button of-button--quiet of-glass" onClick={() => setAsking(false)}>
                {t("ui.otomeForge.ending.keepPlaying")}
              </button>
            </>
          }
        >
          <p className="of-body">{t("ui.otomeForge.ending.confirmText")}</p>
        </Dialog>
      ) : null}
    </section>
  );
}

function ArcChoiceCard({
  runKey,
  options,
  world,
  planned,
  onPlanned,
}: {
  runKey: string;
  options: { options: ArcChoice[]; castFull: boolean };
  world: Pick<RunView["world"], "images" | "content">;
  /** #2982: the next arc's plan (useStoryPlan), which goes on when its request is lost. */
  planned: StoryPlan;
  /** The plan's request ended, planned or not: the cast may have changed (StoryHome castChanged). */
  onPlanned: () => void;
}) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  // The way on being planned, this screen's or (#2982) the one the server says it plans.
  const busy = planned.planning as ArcChoice | null;
  const failed = planned.failed?.error ?? null;
  const [arriving, setArriving] = useState(false);
  // The way on whose survey is open, and the survey itself. It is kept here, so a plan that fails still has
  // the answers for the next try, and Skip the survey empties it.
  const [asking, setAsking] = useState<ArcChoice | null>(null);
  const [survey, setSurvey] = useState<ArcSurvey>({});
  const plan = async (choice: ArcChoice, answers: ArcSurvey, newcomer?: Record<string, unknown>) => {
    // Only what is filled in is sent; nothing filled in sends no survey.
    const sent = surveyOf(answers, world.content);
    const answer = await planned.plan(choice, "/arcs", {
      choice,
      ...(newcomer ? { newcomer } : {}),
      ...(sent ? { survey: sent } : {}),
    });
    if (answer) setArriving(false);
    onPlanned();
  };
  /** The survey is answered or skipped: the way on goes ahead as it always did, with those answers. */
  const goOn = (choice: ArcChoice, answers: ArcSurvey) => {
    setSurvey(answers);
    setAsking(null);
    if (choice === "newcomer") setArriving(true);
    else void plan(choice, answers);
  };
  const ways: Array<{ choice: ArcChoice; title: string; hint: string }> = [
    { choice: "breathe", title: t("ui.otomeForge.story.arcBreathe"), hint: t("ui.otomeForge.story.arcBreatheHint") },
    { choice: "continue", title: t("ui.otomeForge.story.arcContinue"), hint: t("ui.otomeForge.story.arcContinueHint") },
    ...(options.options.includes("newcomer")
      ? [
          {
            choice: "newcomer" as const,
            title: t("ui.otomeForge.story.arcNewcomer"),
            hint: t("ui.otomeForge.story.arcNewcomerHint"),
          },
        ]
      : []),
  ];
  // Someone new is written first, then the arc that brings them in (#1983).
  const cost = options.options.includes("newcomer")
    ? "ui.otomeForge.story.arcChoiceNewcomerCost"
    : "ui.otomeForge.story.arcChoiceCost";
  return (
    <section className="of-section of-glass of-story-next" aria-labelledby="of-arc-choice">
      <p className="of-eyebrow">{t("ui.otomeForge.story.arcChoiceTitle")}</p>
      <h2 id="of-arc-choice" className="of-section-title">
        {t("ui.otomeForge.story.arcChoiceText")}
      </h2>
      {busy ? null : (
        <>
          <p className="of-hint">{t(cost)}</p>
          {failed ? <p className="of-notice of-notice--error">{otome.errorMessage(failed)}</p> : null}
          <div className="of-choices">
            {ways.map((way) => (
              <button
                key={way.choice}
                type="button"
                className="of-button of-button--quiet of-glass of-arc-way"
                onClick={() => setAsking(way.choice)}
              >
                <strong>{way.title}</strong>
                <span className="of-hint">{way.hint}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {/* Someone new's wait shows these in their dialog while it is open, never a second copy behind its scrim. */}
      {busy && !(busy === "newcomer" && arriving) ? (
        <>
          <p className="of-hint of-planning" role="status">
            {t("ui.otomeForge.story.arcPlanning")}
          </p>
          <p className="of-hint">{t("ui.otomeForge.story.planningLeave")}</p>
          <StorySoFar runKey={runKey} />
        </>
      ) : null}
      {asking ? (
        <SurveyDialog
          content={world.content}
          value={survey}
          onChange={setSurvey}
          onPlan={() => goOn(asking, survey)}
          onSkip={() => goOn(asking, {})}
          onClose={() => setAsking(null)}
        />
      ) : null}
      {arriving ? (
        <NewcomerDialog
          runKey={runKey}
          images={world.images}
          busy={busy === "newcomer"}
          onClose={() => setArriving(false)}
          onArrive={(newcomer) => void plan("newcomer", survey, newcomer)}
        />
      ) : null}
    </section>
  );
}

const SURVEY_RATING_KEYS: Record<SurveyRating, string> = {
  story: "ui.otomeForge.story.surveyStory",
  characters: "ui.otomeForge.story.surveyCharacters",
  plot: "ui.otomeForge.story.surveyPlot",
  romance: "ui.otomeForge.story.surveyRomance",
  sex: "ui.otomeForge.story.surveySex",
  dark: "ui.otomeForge.story.surveyDark",
};

const SURVEY_ANSWER_KEYS: Record<SurveyAnswer, string> = {
  liked: "ui.otomeForge.story.surveyLiked",
  disliked: "ui.otomeForge.story.surveyDisliked",
  wants: "ui.otomeForge.story.surveyWants",
  wantsSex: "ui.otomeForge.story.surveyWantsSex",
  wantsDark: "ui.otomeForge.story.surveyWantsDark",
};

/**
 * "How was that arc?", asked before the next arc is planned: the arc just finished, rated 1 to 5 part by part
 * and answered in the player's own words, every one optional. The sex scenes' questions show at explicit Heat alone and
 * the dark side's in Dark romance alone (surveyAsks). Each rating is setup's radio group (Pills), whose first choice
 * takes a rating back. Plan the arc goes on with the answers, Skip the survey with none, and closing it plans nothing.
 */
function SurveyDialog({
  content,
  value,
  onChange,
  onPlan,
  onSkip,
  onClose,
}: {
  content: RunView["world"]["content"];
  value: ArcSurvey;
  onChange: (value: ArcSurvey) => void;
  onPlan: () => void;
  onSkip: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const hintId = useId();
  const scores = [
    { value: "", label: t("ui.otomeForge.story.surveyNoRating") },
    ...QUIZ_SCALE.map((score) => ({ value: String(score), label: String(score) })),
  ];
  return (
    <Dialog
      wide
      title={t("ui.otomeForge.story.surveyTitle")}
      describedBy={hintId}
      onClose={onClose}
      actions={
        <>
          <button type="button" className="of-button of-button--quiet of-glass" onClick={onClose}>
            {t("ui.otomeForge.reader.cancel")}
          </button>
          <button type="button" className="of-button of-button--quiet of-glass" onClick={onSkip}>
            {t("ui.otomeForge.story.surveySkip")}
          </button>
          <button type="button" className="of-button of-button--primary" onClick={onPlan}>
            {t("ui.otomeForge.story.surveyPlan")}
          </button>
        </>
      }
    >
      <p id={hintId} className="of-hint">
        {t("ui.otomeForge.story.surveyHint")}
      </p>
      {SURVEY_RATINGS.filter((key) => surveyAsks(content, key)).map((key) => (
        <Pills
          key={key}
          small
          legend={t(SURVEY_RATING_KEYS[key])}
          value={String(value[key] ?? "")}
          options={scores}
          onChange={(score) => onChange({ ...value, [key]: score ? Number(score) : undefined })}
        />
      ))}
      {SURVEY_ANSWERS.filter((key) => surveyAsks(content, key)).map((key) => (
        <TextField
          key={key}
          label={t(SURVEY_ANSWER_KEYS[key])}
          value={value[key] ?? ""}
          max={SURVEY_ANSWER_MAX}
          rows={2}
          counter
          onChange={(text) => onChange({ ...value, [key]: text })}
        />
      ))}
    </Dialog>
  );
}

/**
 * Who arrives (#1983): one of the player's cards, or someone invented. While they and their arc are written, the
 * dialog shows the arc's planning status and what happened so far (#2040) in place of the choices.
 */
function NewcomerDialog({
  runKey,
  images,
  busy,
  onClose,
  onArrive,
}: {
  runKey: string;
  images: RunView["world"]["images"];
  busy: boolean;
  onClose: () => void;
  onArrive: (newcomer: Record<string, unknown>) => void;
}) {
  const { t } = useTranslation();
  const cards = useCharacterOptions();
  // #2475: a card a love interest or friend already has is not offered (the server refuses it too), as in Add a friend.
  const run = useRun(runKey).data;
  const linked = new Set([...(run?.lis ?? []), ...(run?.friends ?? [])].flatMap((person) => person.cardId ?? []));
  const offered = cards.items.filter((card) => !linked.has(card.id));
  const [mode, setMode] = useState<"card" | "archetype">("card");
  const [cardId, setCardId] = useState("");
  const [name, setName] = useState("");
  const [archetype, setArchetype] = useState(ARCHETYPE_IDS[0]);
  // A card carries no pronouns of its own: the player picks them, as setup asks (#1985).
  const [pronouns, setPronouns] = useState<PronounChoice>(emptyPronouns());
  const resolved = resolvePronouns(pronouns);
  const byItself = usePaintsByItself(images);
  return (
    <Dialog
      title={t("ui.otomeForge.story.newcomerTitle")}
      onClose={onClose}
      actions={
        <>
          {/* #2982: closed while their arc plans, the plan goes on and the Story screen says so. */}
          <button type="button" className="of-button of-button--quiet of-glass" onClick={onClose}>
            {t("ui.otomeForge.home.close")}
          </button>
          <button
            type="button"
            className="of-button of-button--primary"
            disabled={busy || !resolved || (mode === "card" ? !cardId : !name.trim())}
            onClick={() =>
              onArrive(
                mode === "card"
                  ? { source: "card", cardId, pronouns: resolved }
                  : {
                      source: "archetype",
                      archetype,
                      name: name.trim(),
                      pronouns: resolved,
                    },
              )
            }
          >
            {t("ui.otomeForge.story.newcomerConfirm")}
          </button>
        </>
      }
    >
      {busy ? (
        <>
          <p className="of-hint of-planning" role="status">
            {t("ui.otomeForge.story.arcPlanning")}
          </p>
          <p className="of-hint">{t("ui.otomeForge.story.planningLeave")}</p>
          <StorySoFar runKey={runKey} />
        </>
      ) : (
        <>
          <p className="of-hint">{t("ui.otomeForge.story.newcomerCost")}</p>
          {images.connectionId ? (
            <CostHint
              images={1}
              note={t(byItself ? "ui.otomeForge.story.newcomerLookAutoNote" : "ui.otomeForge.story.newcomerLookNote")}
            />
          ) : null}
          <fieldset className="of-field">
            <label>
              <input type="radio" checked={mode === "card"} onChange={() => setMode("card")} />{" "}
              {t("ui.otomeForge.story.newcomerCard")}
            </label>
            <label>
              <input type="radio" checked={mode === "archetype"} onChange={() => setMode("archetype")} />{" "}
              {t("ui.otomeForge.story.newcomerScratch")}
            </label>
          </fieldset>
          <PronounPicker legend={t("ui.otomeForge.story.newcomerPronouns")} value={pronouns} onChange={setPronouns} />
          {mode === "card" ? (
            // Setup's card tiles (CastStep): a grid with a check on the one chosen. The of-cast-pick classes this used
            // had no styles, so the list fell apart and a tap showed nothing.
            <ul className="of-tiles of-tiles--scroll" aria-label={t("ui.otomeForge.story.newcomerCard")}>
              {offered.map((card) => {
                const picked = cardId === card.id;
                return (
                  <li key={card.id}>
                    <button
                      type="button"
                      className="of-tile of-glass"
                      data-checked={picked}
                      aria-pressed={picked}
                      title={card.name}
                      onClick={() => setCardId(card.id)}
                    >
                      <Avatar
                        name={card.name}
                        url={card.avatarUrl}
                        crop={card.avatarCrop}
                        accent={nameAccent(card.name)}
                      />
                      <span className="of-tile-name">{card.name}</span>
                      {card.title ? <span className="of-tile-title">{card.title}</span> : null}
                      {picked ? (
                        <span className="of-tile-check" aria-hidden="true">
                          <Check size={12} strokeWidth={3} />
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <>
              <label className="of-field">
                <span>{t("ui.otomeForge.story.newcomerName")}</span>
                <input value={name} maxLength={80} onChange={(event) => setName(event.target.value)} />
                <span className="of-hint">{t("ui.otomeForge.story.newcomerNameHint")}</span>
              </label>
              <label className="of-field">
                <span>{t("ui.otomeForge.story.newcomerArchetype")}</span>
                <select value={archetype} onChange={(event) => setArchetype(event.target.value as typeof archetype)}>
                  {ARCHETYPE_IDS.map((id) => (
                    <option key={id} value={id}>
                      {ARCHETYPES[id].name}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
        </>
      )}
    </Dialog>
  );
}

/** #3107: what a story planned in the background is asked for as: the ending and a friend's have no key until then. */
const sideStoryId = (kind: SideStoryKind, li: string) => `${kind}:${li}`;

/** A request for one, with the plan there was before it. */
interface AskedStory {
  id: string;
  before?: string;
}
/** `plan` when `request` began it. */
const begunBy = (request: AskedStory, plan?: SideStoryPlan | null) =>
  plan && plan.id !== request.before && sideStoryId(plan.kind, plan.cast[0] ?? "") === request.id ? plan : null;

/**
 * Opens a route, repair, extra, bond or friend's story, the ending or his side (POST arcPath). #3107: the server answers
 * with a plan it goes on with by itself (StoryView.sideStory, read again every few seconds while it runs): `background`
 * is that plan, whoever asked for it, `running` the same while it is planned, and `landed` the chapter saved by the one
 * this screen waits for (`watch`). An answer that holds the chapter (his side, written with no model call, or a server
 * not restarted since the update) opens it at once.
 */
function usePlanChapter(runKey: string, story: ReturnType<typeof useStory>) {
  const otome = useOtomeApi();
  const queryClient = useQueryClient();
  const abortRef = useRef<AbortController | null>(null);
  const busy = useRef(false);
  const [asked, setAsked] = useState<AskedStory | null>(null);
  // The request whose Cancel came before its answer, and whether the plan it began is still to be stopped.
  const cancelled = useRef<AbortController | null>(null);
  const [dropping, setDropping] = useState(false);
  const [planning, setPlanning] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ id: string; error: unknown } | null>(null);
  const [stopped, setStopped] = useState(false);
  const [watched, setWatched] = useState<string | null>(null);
  // The plan not to show again: cancelled, or its failure seen and closed.
  const [left, setLeft] = useState<string | null>(null);
  const kept = story.data?.sideStory;
  const background = kept && kept.id !== left && kept.state !== "ready" ? kept : null;
  const running = background?.state === "planning" ? background : null;
  const mine = !!watched && kept?.id === watched;
  // The plan the last request began, whatever became of its answer.
  const begun = asked ? begunBy(asked, kept) : null;
  // One object per failure kept (the query keeps an unchanged plan as it was), so the dialog's focus moves only once.
  const keptFailure = useMemo(
    () =>
      background?.state === "failed"
        ? { id: background.id, error: routeError(background.status, background.body) as unknown }
        : null,
    [background],
  );
  const refresh = () => void queryClient.invalidateQueries({ queryKey: storyQueryKey(runKey) });
  /** Stops a plan in the background, or has the server forget that it failed. */
  const drop = useCallback(
    async (id: string) => {
      setLeft(id);
      try {
        await otome.post(`${runPath(runKey)}/side-stories/cancel`, { id });
      } catch (error) {
        // It is still there: show it again.
        console.warn("Otome Hearth could not cancel the story's plan", error);
        setLeft(null);
        setStopped(false);
      }
      void queryClient.invalidateQueries({ queryKey: storyQueryKey(runKey) });
    },
    [otome, queryClient, runKey],
  );

  // Leaving drops the request, never the write: a plan that lands later is kept for the next visit. A cancelled request
  // goes on, since its answer names the plan to stop.
  useEffect(
    () => () => {
      if (cancelled.current !== abortRef.current) abortRef.current?.abort();
    },
    [],
  );

  const watch = (id: string) => {
    setFailed(null);
    setStopped(false);
    setWatched(id);
  };
  // A request lost on the way (a locked phone) whose plan the server began all the same is no failure, nor is one refused
  // because this very story is being planned (asked for again right after a Cancel).
  const refusal = failed && otomeErrorCode(failed.error);
  if (begun && failed && (refusal === null || refusal === "conflict")) watch(begun.id);
  // Cancelled, and its answer late: the plan is stopped, or its failure forgotten, once the story names it.
  useEffect(() => {
    if (!dropping || !begun) return;
    setDropping(false);
    if (begun.state !== "ready") void drop(begun.id);
  }, [begun, drop, dropping]);

  const plan = async (id: string, path: string, body: RequestBody, onPlanned: (key: string) => void) => {
    if (busy.current) return;
    busy.current = true;
    const controller = new AbortController();
    abortRef.current = controller;
    setPlanning(id);
    const request: AskedStory = { id, before: kept?.id };
    setAsked(request);
    setDropping(false);
    setFailed(null);
    setStopped(false);
    setWatched(null);
    try {
      const answer = await otome.post<{ chapter: ChapterView } | { plan: SideStoryPlan }>(
        `${runPath(runKey)}${path}`,
        body,
        { signal: controller.signal },
      );
      if (cancelled.current === controller) {
        setDropping(false);
        if ("plan" in answer) await drop(answer.plan.id);
        else refresh();
        return;
      }
      if ("plan" in answer) {
        // A read sent before the plan began would say there is none.
        await queryClient.cancelQueries({ queryKey: storyQueryKey(runKey) });
        queryClient.setQueryData<StoryView>(
          storyQueryKey(runKey),
          (before) => before && { ...before, sideStory: answer.plan },
        );
        setWatched(answer.plan.id);
        setPlanning(null);
        refresh();
        return;
      }
      refresh();
      onPlanned(answer.chapter.key);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (cancelled.current === controller) {
        const lost = otomeErrorCode(error) === null;
        const begunNow = lost
          ? await planAfterLoss(queryClient, async () =>
              begunBy(request, (await otome.get<StoryView>(`${runPath(runKey)}/story`)).sideStory),
            )
          : null;
        // Asked for again meanwhile, it is wanted.
        if (abortRef.current !== controller) return;
        if (begunNow || !lost) setDropping(false);
        if (begunNow && begunNow.state !== "ready") await drop(begunNow.id);
        else refresh();
        return;
      }
      setFailed({ id, error });
      setPlanning(null);
      // A chapter that is locked (or no longer offered) means the screen is behind: it reads the story again. So it
      // does after a request lost on the way (no code), which may have started its plan all the same.
      const code = otomeErrorCode(error);
      if (code === "locked" || code === "conflict" || code === null) refresh();
    } finally {
      if (abortRef.current === controller) busy.current = false;
    }
  };

  const cancel = async () => {
    setStopped(true);
    if (!planning && running) return drop(running.id);
    cancelled.current = abortRef.current;
    setDropping(true);
    busy.current = false;
    setPlanning(null);
    // An older server plans it in the queue this stops; on this one, that would stop a scene being written.
    if (kept === undefined) await cancelStoryWork(otome.post, runKey);
    refresh();
  };

  return {
    planning: planning ?? (mine && running ? running.id : null),
    failed: failed ?? (mine ? keptFailure : null),
    // A plan waited for that the server no longer knows was cancelled elsewhere, or stopped by a restart.
    stopped: stopped || (!!watched && !mine),
    background,
    running,
    landed: mine && kept?.state === "ready" ? kept.key : null,
    plan,
    cancel,
    watch,
    dismiss: () => {
      if (background?.state === "failed") void drop(background.id);
    },
    /** The window closed: a plan goes on, a failure seen there is not shown again. */
    close: () => {
      setWatched(null);
      setFailed(null);
      setStopped(false);
      if (mine && background?.state === "failed") void drop(background.id);
    },
  };
}

/** #2982: the plan this screen asked for: what and which number, and once its request was lost, its error and when. */
interface AskedPlan {
  target: string;
  number: number;
  lost?: { error: unknown; at: number };
}

/**
 * #2982: the next arc's or main chapter's plan (POST /arcs, POST /chapters/next), which the server goes on writing when
 * its request is lost. A request that ends with no answer from the route (a locked phone, a closed app, a proxy's
 * timeout) is no failure: the story is read again, and what the server says settles it. `planning` is the way on or
 * the Lead being planned, this screen's request or the plan the server says it runs (StoryView.plan, read again every
 * few seconds while it runs); `failed`, the route's answer, the failure the server kept, or a lost request's own error
 * when the story read after it finds the plan neither running, failed nor planned. `number` is the arc's or chapter's
 * to plan now, null while none is; `onLanded` hears of a lost request's plan that landed.
 */
function useStoryPlan(
  runKey: string,
  kind: StoryPlanView["kind"],
  number: number | null,
  story: { data?: StoryView; dataUpdatedAt: number },
  onLanded: (number: number) => void,
) {
  const otome = useOtomeApi();
  const queryClient = useQueryClient();
  const abortRef = useRef<AbortController | null>(null);
  const [asked, setAsked] = useState<AskedPlan | null>(null);
  const [failed, setFailed] = useState<{ target: string; number: number; error: unknown } | null>(null);
  const [stopped, setStopped] = useState(false);
  // The failure the server kept that the player has seen and closed: not shown again until the next plan.
  const [dismissed, setDismissed] = useState<string | null>(null);

  // Leaving drops the request, never the plan: the server goes on and saves it.
  useEffect(() => () => abortRef.current?.abort(), []);

  const status = story.data?.plan;
  const server = status && status.kind === kind && status.number === number ? status : null;
  const kept = server?.state === "failed" ? server : null;
  const keptKey = kept ? `${kept.target}:${kept.status}:${kept.body.code ?? ""}:${kept.body.error}` : null;
  // One object per failure kept (the query keeps an unchanged plan as it was), so the dialog's focus moves only once.
  const keptFailure = useMemo(
    () =>
      kept ? { target: kept.target, number: kept.number, error: routeError(kept.status, kept.body) as unknown } : null,
    [kept],
  );
  const refresh = () => void queryClient.invalidateQueries({ queryKey: storyQueryKey(runKey) });

  // A lost request waits for a read of the story made after it, and while the server still plans, for the next ones.
  // Then a failure the server kept shows as it is, a number no longer to plan means the plan landed, and anything else
  // is the request's own error.
  useEffect(() => {
    if (!asked?.lost || story.dataUpdatedAt <= asked.lost.at || server?.state === "planning") return;
    setAsked(null);
    if (server) return;
    if (number === asked.number) setFailed({ target: asked.target, number: asked.number, error: asked.lost.error });
    else onLanded(asked.number);
  }, [asked, story.dataUpdatedAt, server, number, onLanded]);
  // While the phone is still offline that read fails too: it is tried again every few seconds.
  const lost = !!asked?.lost;
  useEffect(() => {
    if (!lost) return;
    const timer = window.setInterval(
      () => void queryClient.invalidateQueries({ queryKey: storyQueryKey(runKey) }),
      PLAN_POLL_MS,
    );
    return () => window.clearInterval(timer);
  }, [lost, queryClient, runKey]);

  const planning = asked?.target ?? (server?.state === "planning" ? server.target : null);
  const shown = planning
    ? null
    : failed && failed.number === number
      ? failed
      : keptFailure && keptKey !== dismissed
        ? keptFailure
        : null;

  /** Sends the plan; its answer, or null when it failed, was lost, was left or another plan runs. */
  const plan = async <T,>(target: string, path: string, body: RequestBody): Promise<T | null> => {
    if (number === null || planning) return null;
    const controller = new AbortController();
    abortRef.current = controller;
    const sent: AskedPlan = { target, number };
    setAsked(sent);
    setFailed(null);
    setStopped(false);
    setDismissed(null);
    const settle = (next: AskedPlan | null) => setAsked((current) => (current === sent ? next : current));
    try {
      const answer = await otome.post<T>(`${runPath(runKey)}${path}`, body, { signal: controller.signal });
      settle(null);
      return answer;
    } catch (error) {
      if (controller.signal.aborted) return null;
      if (otomeErrorCode(error) === null) {
        settle({ ...sent, lost: { error, at: Date.now() } });
      } else {
        settle(null);
        setFailed({ target, number: sent.number, error });
      }
      return null;
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      refresh();
    }
  };

  const cancel = async () => {
    abortRef.current?.abort();
    setAsked(null);
    setStopped(true);
    await cancelStoryWork(otome.post, runKey, true);
    refresh();
  };

  /** The failure shown is closed: the server's is not shown again until the next plan. */
  const dismiss = () => {
    setFailed(null);
    if (keptKey) setDismissed(keptKey);
  };

  return { planning, failed: shown, stopped, plan, cancel, dismiss };
}

type StoryPlan = ReturnType<typeof useStoryPlan>;

/**
 * The dialog's body is replaced under the focused control (a choice by the planning status, the status by the
 * failure): focus moves to what took its place, Cancel while it plans and Retry when it failed, so it never leaves.
 */
function useDialogFocus(actionRef: RefObject<HTMLButtonElement | null>, planning: string | null, failed: unknown) {
  useEffect(() => {
    const panel = actionRef.current?.closest<HTMLElement>('[role="dialog"]');
    if (!panel) return;
    const active = document.activeElement;
    const lost = !active || active === document.body || !panel.contains(active);
    if (failed) (panel.querySelector<HTMLElement>(".of-declined [data-autofocus]") ?? actionRef.current)?.focus();
    else if (planning && lost) actionRef.current?.focus();
  }, [actionRef, planning, failed]);
}

// Arcs: routes, ruptures and repairs

/**
 * A route or repair chapter, an extra story (#2025) or his side of story arc `arc` (#2155), to open, planning it first
 * when it has no plan yet.
 */
type ArcTarget =
  /**
   * #2458: a friend's rank or make-up story (`li` is the friend); #2459: the ending's next step (`li` and `key` "").
   * #3107: `waits` when another story was being planned as this one was tapped: nothing was asked for.
   */
  | { kind: SideStoryKind; li: string; key: string; waits?: true }
  /** His side of story arc `arc` (#2155): the route always needs the arc it belongs to. */
  | { kind: "side"; li: string; key: string; arc: number };

const ARC_PATHS = { repair: "repairs", prestige: "prestige", bond: "bond", side: "sides" } as const;

/**
 * POST /runs/:run/routes/:li/next, /repairs/:li, /prestige/:li, /bond/:li or /sides/:li; #2458 /friends/:li/rank or
 * /friends/:li/mend; #2459 /ending.
 */
const arcPath = (target: ArcTarget) =>
  target.kind === "route"
    ? `/routes/${encodeURIComponent(target.li)}/next`
    : target.kind === "rank" || target.kind === "mend"
      ? `/friends/${encodeURIComponent(target.li)}/${target.kind}`
      : target.kind === "ending"
        ? "/ending"
        : `/${ARC_PATHS[target.kind]}/${encodeURIComponent(target.li)}`;

const ARC_DIALOG_KEYS: Record<ArcTarget["kind"], { title: string; planning: string; locked: string }> = {
  route: {
    title: "ui.otomeForge.arcs.routeDialogTitle",
    planning: "ui.otomeForge.arcs.planningRoute",
    locked: "ui.otomeForge.arcs.lockedNow",
  },
  repair: {
    title: "ui.otomeForge.arcs.repairDialogTitle",
    planning: "ui.otomeForge.arcs.planningRepair",
    locked: "ui.otomeForge.arcs.lockedNow",
  },
  prestige: {
    title: "ui.otomeForge.story.prestigeNew",
    planning: "ui.otomeForge.arcs.planningPrestige",
    locked: "ui.otomeForge.story.prestigeLocked",
  },
  // A bond rank's story, planned on the tap like the others.
  bond: {
    title: "ui.otomeForge.story.bondNew",
    planning: "ui.otomeForge.arcs.planningBond",
    locked: "ui.otomeForge.arcs.bondLocked",
  },
  side: {
    title: "ui.otomeForge.arcs.sideTitle",
    planning: "ui.otomeForge.arcs.planningSide",
    locked: "ui.otomeForge.arcs.sideLocked",
  },
  // #2458: a friend's stories, planned on the tap like the others.
  rank: {
    title: "ui.otomeForge.friends.rankDialogTitle",
    planning: "ui.otomeForge.friends.planningRank",
    locked: "ui.otomeForge.friends.lockedNow",
  },
  mend: {
    title: "ui.otomeForge.friends.mendDialogTitle",
    planning: "ui.otomeForge.friends.planningMend",
    locked: "ui.otomeForge.friends.lockedNow",
  },
  // #2459: the finale, then the epilogue.
  ending: {
    title: "ui.otomeForge.ending.dialogTitle",
    planning: "ui.otomeForge.ending.planning",
    locked: "ui.otomeForge.ending.lockedNow",
  },
};

/** Pronoun-safe text for a love interest: the name, and the pronouns stored in the bible (never assumed). */
const pronounValues = (li: Pick<RunLiView, "name" | "pronouns">) => ({
  name: li.name,
  subject: li.pronouns.subject,
  object: li.pronouns.object,
  possessive: li.pronouns.possessive,
});

function RuptureBanner({
  repair,
  view,
  entry,
  onMakeItRight,
}: {
  repair: RepairEntry;
  view: RunView;
  entry: StoryChapterEntry | null;
  onMakeItRight: () => void;
}) {
  const { t } = useTranslation();
  const li = view.lis.find((item) => item.id === repair.li);
  if (!li) return null;
  const accent = accentOf(li);
  const titleId = `of-rupture-${li.id}`;
  return (
    <section
      className="of-section of-glass of-rupture"
      aria-labelledby={titleId}
      style={{ "--of-li-accent": accent } as CSSProperties}
    >
      <div className="of-rupture-head">
        <span className="of-rupture-mark" aria-hidden="true">
          <Avatar name={li.name} url={li.portrait} accent={accent} size={44} />
          <span className="of-rupture-crack">
            <HeartCrack size={14} strokeWidth={2.2} />
          </span>
        </span>
        <div className="of-chapter-heading">
          <p className="of-eyebrow">{t("ui.otomeForge.arcs.ruptureEyebrow")}</p>
          <h2 id={titleId} className="of-chapter-title">
            {t("ui.otomeForge.arcs.ruptureTitle", pronounValues(li))}
          </h2>
        </div>
      </div>
      <p className="of-body">
        {t(repair.space ? "ui.otomeForge.arcs.heldText" : "ui.otomeForge.arcs.ruptureText", pronounValues(li))}
      </p>
      {repair.space ? (
        <p className="of-hint">
          {t("ui.otomeForge.arcs.clearReward", { ...pronounValues(li), amount: GRIEVANCE_CLEARED_AFFECTION })}
        </p>
      ) : null}
      {needsSpace(repair) ? <SpaceMeter li={li} space={repair.space!} /> : null}
      {needsSpace(repair) ? null : (
        <button
          type="button"
          className="of-button of-button--primary"
          aria-label={t("ui.otomeForge.arcs.makeItRightLabel", pronounValues(li))}
          onClick={onMakeItRight}
        >
          <HeartHandshake size={16} strokeWidth={2} aria-hidden="true" />
          {entry?.state === "in-progress"
            ? t("ui.otomeForge.arcs.makeItRightContinue")
            : t("ui.otomeForge.arcs.makeItRight")}
        </button>
      )}
      {entry || needsSpace(repair) ? null : (
        <>
          <p className="of-cost">
            <Feather size={14} strokeWidth={2} aria-hidden="true" />
            <span>{t("ui.otomeForge.arcs.planCost")}</span>
          </p>
          <ChapterPaintCost images={view.world.images} />
        </>
      )}
    </section>
  );
}

/** #2156: his grievance with her has not had its space yet, so Make it right waits. */
const needsSpace = (repair: RepairEntry | undefined) => !!repair?.space && repair.space.had < repair.space.needed;

/** #2156: how much space his grievance still needs, in words and as a bar. */
function SpaceMeter({ li, space }: { li: RunLiView; space: NonNullable<RepairEntry["space"]> }) {
  const { t } = useTranslation();
  const left = Math.max(0, space.needed - space.had);
  const label = t("ui.otomeForge.arcs.spaceLeft", { ...pronounValues(li), count: left });
  return (
    <div className="of-meter of-space">
      <p className="of-route-lock">
        <HeartCrack size={13} strokeWidth={2.2} aria-hidden="true" />
        <span>{label}</span>
      </p>
      <div
        className="of-meter-bar"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={space.needed}
        aria-valuenow={Math.min(space.had, space.needed)}
      >
        <span style={{ inlineSize: `${(Math.min(space.had, space.needed) / space.needed) * 100}%` }} />
      </div>
    </div>
  );
}

function Routes({
  runKey,
  routes,
  repairs,
  view,
  chapters,
  onOpen,
  onMakeItRight,
  sides,
  bondStories,
  planning,
  onReadSide,
  ended,
}: {
  runKey: string;
  routes: RouteEntry[];
  repairs: RepairEntry[];
  view: RunView;
  chapters: StoryChapterEntry[];
  onOpen: (route: RouteEntry) => void;
  onMakeItRight: (li: string) => void;
  sides: HisSideEntry[];
  /** Each love interest's bond rank whose story waits, so his card says so past his finale. */
  bondStories: BondEntry[];
  /** The key being opened (usePlanChapter's `planning`), so a side's Read shows the wait. */
  planning: string | null;
  onReadSide: (entry: HisSideEntry) => void;
  /** #2459: the story has ended, so no card offers anything to do. */
  ended: boolean;
}) {
  const { t } = useTranslation();
  return (
    <section className="of-section of-glass" aria-labelledby="of-story-routes">
      <h2 id="of-story-routes" className="of-section-title">
        {t("ui.otomeForge.arcs.routesTitle")}
      </h2>
      <p className="of-hint">{t("ui.otomeForge.arcs.routesHint")}</p>
      <ul className="of-routes">
        {routes.map((route) => {
          const li = view.lis.find((item) => item.id === route.li);
          if (!li) return null;
          return (
            <RouteCard
              key={route.li}
              runKey={runKey}
              route={route}
              repair={repairs.find((repair) => repair.li === route.li)}
              li={li}
              entry={route.next ? (chapters.find((chapter) => chapter.key === route.next?.key) ?? null) : null}
              images={view.world.images}
              onOpen={() => onOpen(route)}
              onMakeItRight={() => onMakeItRight(route.li)}
              sides={sides.filter((entry) => entry.li === route.li)}
              bondWaits={bondStories.some((entry) => entry.li === route.li)}
              planning={planning}
              onReadSide={onReadSide}
              ended={ended}
            />
          );
        })}
      </ul>
    </section>
  );
}

function RouteCard({
  runKey,
  route,
  repair,
  li,
  entry,
  images,
  onOpen,
  onMakeItRight,
  sides,
  bondWaits,
  planning,
  onReadSide,
  ended,
}: {
  runKey: string;
  route: RouteEntry;
  /** His repair on offer, while a rupture stands (#2156: with the space his own grievance still needs). */
  repair?: RepairEntry;
  li: RunLiView;
  entry: StoryChapterEntry | null;
  images: RunView["world"]["images"];
  onOpen: () => void;
  onMakeItRight: () => void;
  sides: HisSideEntry[];
  /** His bond rank is reached and its story waits (GET /runs/:run/story `bond`). */
  bondWaits: boolean;
  planning: string | null;
  onReadSide: (entry: HisSideEntry) => void;
  ended: boolean;
}) {
  const { t } = useTranslation();
  const accent = accentOf(li);
  const next = route.next;
  const values = pronounValues(li);
  // Past his finale (no next stage) the route goes on in the bond ranks, 11-20, so the card names the next one,
  // or the one whose story waits, and is complete only at the last rank (C/shared/bond.ts bondStepOf). It said
  // "complete" from the finale on, with ten ranks still ahead.
  const step = next ? null : bondStepOf(li.bond, bondWaits);
  const state = !next
    ? "complete"
    : next.blockedBy === "rupture"
      ? "rupture"
      : next.unlocked
        ? entry?.state === "in-progress"
          ? "reading"
          : "open"
        : "locked";
  const titleId = `of-route-${li.id}`;
  return (
    <li
      className="of-route"
      data-state={state}
      style={{ "--of-li-accent": accent } as CSSProperties}
      aria-labelledby={titleId}
    >
      <div className="of-chapter-head">
        <Avatar name={li.name} url={li.portrait} accent={accent} size={42} />
        <div className="of-chapter-heading">
          <p className="of-chapter-eyebrow">
            {t("ui.otomeForge.arcs.stageNow", { stage: route.stage, name: t(stageNameKey(route.stage)) })}
          </p>
          <h3 id={titleId} className="of-chapter-title">
            {li.name}
          </h3>
        </div>
        {next ? (
          <span className="of-badge of-badge--soft">
            {t("ui.otomeForge.arcs.stageNext", { name: t(stageNameKey(next.stage)) })}
          </span>
        ) : step && "next" in step ? (
          <span className="of-badge of-badge--soft">{t("ui.otomeForge.arcs.stageNext", { name: step.next.name })}</span>
        ) : null}
      </div>
      {next ? (
        <p className="of-route-line">
          <Heart size={12} strokeWidth={2} fill="currentColor" aria-hidden="true" />
          {t("ui.otomeForge.arcs.nextChapter", { ...values, level: next.requires.level })}
        </p>
      ) : step && "waiting" in step ? (
        <p className="of-route-line">
          <BookHeart size={12} strokeWidth={2} aria-hidden="true" />
          {t("ui.otomeForge.arcs.bondWaiting", { ...values, rank: step.waiting.name })}
        </p>
      ) : step ? (
        <p className="of-route-line">
          <Heart size={12} strokeWidth={2} fill="currentColor" aria-hidden="true" />
          {t("ui.otomeForge.arcs.bondNext", { ...values, level: step.next.level, rank: step.next.name })}
        </p>
      ) : (
        <p className="of-route-line">{t("ui.otomeForge.arcs.complete", values)}</p>
      )}
      {state === "open" || state === "reading" ? (
        <div className="of-inline-actions">
          <button
            type="button"
            className="of-button of-button--primary of-button--small"
            aria-label={t(
              state === "reading" ? "ui.otomeForge.arcs.continueLabel" : "ui.otomeForge.arcs.beginLabel",
              values,
            )}
            onClick={onOpen}
          >
            <BookOpen size={14} strokeWidth={2} aria-hidden="true" />
            {state === "reading" ? t("ui.otomeForge.story.continue") : t("ui.otomeForge.arcs.begin")}
          </button>
          {entry ? null : (
            <>
              <p className="of-cost">
                <Feather size={14} strokeWidth={2} aria-hidden="true" />
                <span>{t("ui.otomeForge.arcs.planCost")}</span>
              </p>
              <ChapterPaintCost images={images} />
            </>
          )}
        </div>
      ) : state === "locked" && next ? (
        <p className="of-route-lock">
          <Lock size={13} strokeWidth={2.2} aria-hidden="true" />
          {t("ui.otomeForge.arcs.locked", { level: next.requires.level, current: li.level })}
        </p>
      ) : state === "rupture" ? (
        <div className="of-route-lock">
          <HeartCrack size={13} strokeWidth={2.2} aria-hidden="true" />
          <span>{t("ui.otomeForge.arcs.blocked", values)}</span>
          {needsSpace(repair) ? (
            <span>
              {t("ui.otomeForge.arcs.spaceLeft", { ...values, count: repair!.space!.needed - repair!.space!.had })}
            </span>
          ) : (
            <button type="button" className="of-button of-button--text of-button--small" onClick={onMakeItRight}>
              {t("ui.otomeForge.arcs.makeItRight")}
            </button>
          )}
        </div>
      ) : null}
      {sides.map((side) => (
        <SideRow
          key={side.key}
          entry={side}
          li={li}
          images={images}
          opening={planning === side.key}
          onRead={() => onReadSide(side)}
        />
      ))}
      {ended ? null : <UpsetToggle runKey={runKey} li={li} upset={!!route.upset} />}
    </li>
  );
}

/** #2155: the moment his side tells again, in the words the reader's chapter end and climaxes already use. */
function sideMoment(t: ReturnType<typeof useTranslation>["t"], entry: HisSideEntry, li: RunLiView): string {
  const values = pronounValues(li);
  switch (entry.moment) {
    case "stage":
      return t("ui.otomeForge.arcs.stageUp", {
        ...values,
        stage: entry.stage,
        stageName: t(stageNameKey(entry.stage)),
      });
    case "truth":
      return t("ui.otomeForge.confrontation.truthTitle", values);
    case "walkout":
      return t("ui.otomeForge.confrontation.walkoutTitle", values);
    case "opened":
      return t("ui.otomeForge.closer.openedTitle", values);
    case "shut":
      return t("ui.otomeForge.closer.shutTitle", values);
    default:
      return t("ui.otomeForge.arcs.sideMomentRepair", values);
  }
}

/**
 * #2155: his side of a big moment, waiting under his route (or being read): the arc it belongs to, the moment and its
 * chapter, and Read, which writes its chapter with no model call; its one call is its scene. It paints only a place
 * with no picture yet. While it opens, Read is busy and the cost line (a status) says so.
 */
function SideRow({
  entry,
  li,
  images,
  opening,
  onRead,
}: {
  entry: HisSideEntry;
  li: RunLiView;
  images: RunView["world"]["images"];
  opening: boolean;
  onRead: () => void;
}) {
  const { t } = useTranslation();
  const values = pronounValues(li);
  const title = entry.title || t("ui.otomeForge.story.untitled");
  const titleId = `of-side-${entry.key}`;
  return (
    <div className="of-route-side" role="group" aria-labelledby={titleId}>
      <p className="of-route-side-head">
        <Eye size={15} strokeWidth={2} aria-hidden="true" />
        <span id={titleId}>{t("ui.otomeForge.arcs.sideTitle", values)}</span>
        <span className="of-badge of-badge--soft">
          {entry.arc
            ? t("ui.otomeForge.story.arcHeading", { number: entry.arc })
            : t("ui.otomeForge.story.arcHeadingBefore")}
        </span>
      </p>
      <p className="of-route-side-line">
        {t("ui.otomeForge.arcs.sideMoment", { moment: sideMoment(t, entry, li), title })}
      </p>
      <div className="of-inline-actions">
        <button
          type="button"
          className="of-button of-button--primary"
          aria-label={t(entry.reading ? "ui.otomeForge.arcs.sideContinueLabel" : "ui.otomeForge.arcs.sideReadLabel", {
            ...values,
            title,
          })}
          aria-disabled={opening || undefined}
          aria-busy={opening || undefined}
          onClick={opening ? undefined : onRead}
        >
          <BookOpen size={16} strokeWidth={2} aria-hidden="true" />
          {entry.reading ? t("ui.otomeForge.story.continue") : t("ui.otomeForge.arcs.sideRead")}
        </button>
        {entry.reading ? null : (
          <>
            <p className="of-cost" role="status">
              <Feather size={14} strokeWidth={2} aria-hidden="true" />
              <span>{opening ? t("ui.otomeForge.arcs.planningSide", values) : t("ui.otomeForge.arcs.sideCost")}</span>
            </p>
            <ChapterPaintCost images={images} cost="ui.otomeForge.arcs.sidePaintCost" />
          </>
        )}
      </div>
    </div>
  );
}

/**
 * #2156: "I'm upset with them", beside each one's route at every stage. Pressing it asks first, then tells them (they
 * answer in Messages: 1 call); pressing it again takes it back at once. A toggle: its name stays, aria-pressed says it.
 */
export function UpsetToggle({
  runKey,
  li,
  upset,
}: {
  runKey: string;
  /** #2458: a love interest, or one of her friends. */
  li: Pick<RunLiView, "id" | "name" | "pronouns">;
  upset: boolean;
}) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [said, setSaid] = useState("");
  const values = pronounValues(li);
  const send = async (next: boolean) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await otome.post(`${runPath(runKey)}/routes/${encodeURIComponent(li.id)}/upset`, { upset: next });
      setAsking(false);
      setSaid(t(next ? "ui.otomeForge.arcs.upsetTold" : "ui.otomeForge.arcs.upsetLetGo", values));
      await queryClient.invalidateQueries({ queryKey: storyQueryKey(runKey) });
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="of-route-upset">
      <button
        type="button"
        className="of-button of-button--quiet of-glass of-button--small of-upset-toggle"
        aria-pressed={upset}
        aria-disabled={busy}
        onClick={() => (upset ? void send(false) : setAsking(true))}
      >
        <HeartCrack size={14} strokeWidth={2} aria-hidden="true" />
        {t("ui.otomeForge.arcs.upsetButton", values)}
      </button>
      {upset ? <p className="of-hint">{t("ui.otomeForge.arcs.upsetOn", values)}</p> : null}
      <p className="of-visually-hidden" role="status">
        {said}
      </p>
      {error && !asking ? (
        <p className="of-error" role="alert">
          {otome.errorMessage(error)}
        </p>
      ) : null}
      {asking ? (
        <Dialog
          title={t("ui.otomeForge.arcs.upsetTitle", values)}
          onClose={busy ? undefined : () => setAsking(false)}
          actions={
            <>
              <button
                type="button"
                className="of-button of-button--primary"
                aria-disabled={busy}
                onClick={() => void send(true)}
              >
                {t("ui.otomeForge.arcs.upsetConfirm", values)}
              </button>
              <button
                type="button"
                className="of-button of-button--quiet of-glass"
                aria-disabled={busy}
                onClick={() => !busy && setAsking(false)}
              >
                {t("ui.otomeForge.reader.notNow")}
              </button>
            </>
          }
        >
          <p className="of-body">{t("ui.otomeForge.arcs.upsetText", values)}</p>
          <p className="of-cost">
            <Feather size={14} strokeWidth={2} aria-hidden="true" />
            <span>{t("ui.otomeForge.arcs.upsetCost", values)}</span>
          </p>
          {error ? (
            <p className="of-error" role="alert">
              {otome.errorMessage(error)}
            </p>
          ) : null}
        </Dialog>
      ) : null}
    </div>
  );
}

/** Who a story is with, for its window's and status's texts (the ending has nobody). */
function arcValues(view: RunView, id: string) {
  const li = [...view.lis, ...(view.friends ?? [])].find((item) => item.id === id);
  return li ? pronounValues(li) : { name: "", subject: "", object: "", possessive: "" };
}

/** #3107: a story planned in the background, or why it failed, while its window is closed. */
function SideStoryStatus({
  view,
  plan,
  onCancel,
  onRetry,
  onDismiss,
}: {
  view: RunView;
  plan: SideStoryPlan;
  onCancel: () => void;
  onRetry: (target: ArcTarget) => void;
  onDismiss: () => void;
}) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const titleId = useId();
  const li = plan.cast[0] ?? "";
  const values = arcValues(view, li);
  const keys = ARC_DIALOG_KEYS[plan.kind];
  const locked = plan.state === "failed" && plan.code === "locked";
  return (
    <section className="of-section of-glass of-story-next" aria-labelledby={titleId}>
      <h2 id={titleId} className="of-section-title">
        {t(keys.title, values)}
      </h2>
      {plan.state === "failed" ? (
        <>
          <p className="of-notice of-notice--error" role="alert">
            {locked ? t(keys.locked, values) : otome.errorMessage(routeError(plan.status, plan.body))}
          </p>
          <div className="of-inline-actions">
            <button type="button" className="of-button of-button--quiet of-glass" onClick={onDismiss}>
              {t("ui.otomeForge.reader.notNow")}
            </button>
            {locked ? null : (
              <button
                type="button"
                className="of-button of-button--primary"
                onClick={() => onRetry({ kind: plan.kind, li, key: "" })}
              >
                <RotateCcw size={16} strokeWidth={2} aria-hidden="true" />
                {t("ui.otomeForge.common.retry")}
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="of-planning" role="status">
            <Heart className="of-pulse" size={22} strokeWidth={1.6} fill="currentColor" aria-hidden="true" />
            <p className="of-body">{t(keys.planning, values)}</p>
            <p className="of-hint">{t("ui.otomeForge.story.planningLeave")}</p>
          </div>
          <button type="button" className="of-button of-button--quiet of-glass" onClick={onCancel}>
            <X size={16} strokeWidth={2} aria-hidden="true" />
            {t("ui.otomeForge.reader.cancel")}
          </button>
        </>
      )}
    </section>
  );
}

/**
 * A route or repair chapter, or an extra story, being planned (one model call, with Cancel); then it opens. A locked one
 * says why. #3107: it closes once the story is planned in the background, which goes on (SideStoryStatus); his side,
 * written at once with no model call, holds it open.
 */
function ArcPlanDialog({
  view,
  target,
  planning: { planning, failed, stopped, running, cancel },
  onRetry,
  onClose,
}: {
  view: RunView;
  target: ArcTarget;
  planning: ReturnType<typeof usePlanChapter>;
  onRetry: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const actionRef = useRef<HTMLButtonElement>(null);
  useDialogFocus(actionRef, planning, failed);
  const values = arcValues(view, target.li);
  const locked = failed && otomeErrorCode(failed.error) === "locked";
  const leavable = !!running && planning === running.id;
  if (target.kind !== "side" && target.waits) {
    return (
      <Dialog
        title={t(ARC_DIALOG_KEYS[target.kind].title, values)}
        onClose={onClose}
        actions={
          <button type="button" className="of-button of-button--quiet of-glass" onClick={onClose}>
            {t("ui.otomeForge.home.close")}
          </button>
        }
      >
        <p className="of-body">{t("ui.otomeForge.story.planWaits")}</p>
      </Dialog>
    );
  }
  return (
    <Dialog
      wide
      title={t(ARC_DIALOG_KEYS[target.kind].title, values)}
      // Opened while it plans: focus starts on Cancel, never on the quiz under it (#2174).
      initialFocus={planning ? actionRef : undefined}
      onClose={planning && !leavable ? undefined : onClose}
      actions={
        planning ? (
          <>
            <button
              ref={actionRef}
              type="button"
              className="of-button of-button--quiet of-glass"
              onClick={() => void cancel()}
            >
              <X size={16} strokeWidth={2} aria-hidden="true" />
              {t("ui.otomeForge.reader.cancel")}
            </button>
            {leavable ? (
              <button type="button" className="of-button of-button--quiet of-glass" onClick={onClose}>
                {t("ui.otomeForge.home.close")}
              </button>
            ) : null}
          </>
        ) : (
          <>
            {stopped ? (
              <button type="button" className="of-button of-button--primary" onClick={onRetry}>
                <RotateCcw size={16} strokeWidth={2} aria-hidden="true" />
                {t("ui.otomeForge.common.retry")}
              </button>
            ) : null}
            <button ref={actionRef} type="button" className="of-button of-button--quiet of-glass" onClick={onClose}>
              {t("ui.otomeForge.reader.notNow")}
            </button>
          </>
        )
      }
    >
      {planning ? (
        <>
          <div className="of-planning" role="status">
            <Heart className="of-pulse" size={28} strokeWidth={1.6} fill="currentColor" aria-hidden="true" />
            <p className="of-body">{t(ARC_DIALOG_KEYS[target.kind].planning, values)}</p>
            <p className="of-hint">{t("ui.otomeForge.story.planningHint")}</p>
            {leavable ? <p className="of-hint">{t("ui.otomeForge.story.planningLeave")}</p> : null}
          </div>
          <PersonalityQuiz runKey={view.runKey} lis={view.lis} />
        </>
      ) : locked ? (
        <p className="of-notice" role="alert">
          <Lock size={15} strokeWidth={2} aria-hidden="true" />
          <span>{t(ARC_DIALOG_KEYS[target.kind].locked, values)}</span>
        </p>
      ) : failed ? (
        <DeclinedPanel error={failed.error} run={view} job="structured" onRetry={onRetry} />
      ) : stopped ? (
        <p className="of-hint" role="status">
          {t("ui.otomeForge.story.planStopped")}
        </p>
      ) : null}
    </Dialog>
  );
}
