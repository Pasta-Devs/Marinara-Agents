// Otome Hearth: Album → Hangouts (#2458), the hangouts with her friends, and a new one
// GET /runs/:run/hangouts lists them, newest first: each opens in the reader (to finish or read again), and a finished
// one offers its memento (POST .../memento, one image, on the tap; the prompt review first when the Engine reviews
// prompts). Plan a hangout asks, as Date Night did, where (one of Date Night's places, a place the story has painted,
// or "they choose"), who comes (any of her friends whose grievance does not stand) and what she wears, then plans it
// (POST /runs/:run/hangouts: one text call) and opens it. A friend's invitation in Messages opens the same dialog with
// them chosen and "they choose" picked; accepting it there is the plan (`invite`). #2502: the cards are Album → Dates'
// (.of-album-date); the plan may say what she wants to talk about (`topic`), and Close stops a plan being written, as
// Date Night's Cancel does. #2933: the plan dialog's frame (PlanDialog) and its Who comes tiles (WhoTiles) also plan a
// date she invites love interests on (Album → Dates).
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Check, Image as ImageIcon, PartyPopper } from "lucide-react";
import { useOtomeApi } from "../../api";
import { Avatar } from "../../components/Avatar";
import { CostHint } from "../../components/CostHint";
import { Dialog } from "../../components/Dialog";
import { PaintButton, usePaintOnTap } from "../../components/PaintOnTap";
import { cancelStoryWork, runPath, storyQueryKey } from "../../hooks/use-reader";
import { runQueryKey } from "../../hooks/use-run";
import { accentOf } from "../../lib/accent";
import type { ChapterView, LiId, Paint, RunFriendView, RunLiView, RunView } from "../../shared/api-types";
import { BASE_LOOK, PARTNER_CHOICE } from "../../shared/dates";
import { HANGOUT_TOPIC_MAX } from "../../shared/friends";
import { LookPicker, wornDateLook } from "../dates/LookPicker";
import { PlacePicker, paintedPlaces, type PlacePick } from "../dates/PlacePicker";
import { TextField } from "../setup/parts";
import { useWardrobe } from "../wardrobe/Wardrobe";

/** A hangout as the tab lists it (GET /runs/:run/hangouts). */
type HangoutEntry = ChapterView & { state: "done" | "in-progress"; memento: boolean };

/** A friend's invitation to hang out, accepted from Messages: who asked, and their message. */
export interface HangoutInvite {
  friend: LiId;
  message: string;
}

const hangoutsKey = (runKey: string) => [...runQueryKey(runKey), "hangouts"] as const;

function useHangouts(runKey: string) {
  const otome = useOtomeApi();
  return useQuery({
    queryKey: hangoutsKey(runKey),
    queryFn: () => otome.get<{ hangouts: HangoutEntry[]; free: LiId[] }>(`${runPath(runKey)}/hangouts`),
    refetchOnMount: "always",
    refetchInterval: (query) =>
      query.state.data?.hangouts.some((entry) => entry.friendStory?.memento?.art.state === "pending") ? 4000 : false,
  });
}

export function Hangouts({
  runKey,
  view,
  onOpenStory,
  invite,
  onInviteDone,
}: {
  runKey: string;
  view: RunView;
  onOpenStory: (key: string) => void;
  invite?: HangoutInvite | null;
  onInviteDone?: () => void;
}) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const hangouts = useHangouts(runKey);
  // #2459: an ended story plans nothing, so an invitation is not opened.
  const [planning, setPlanning] = useState<HangoutInvite | "new" | null>(view.ended ? null : (invite ?? null));
  useEffect(() => {
    if (invite && !view.ended) setPlanning(invite);
  }, [invite, view.ended]);
  const friends = view.friends ?? [];
  const nameOf = (id: LiId) => friends.find((friend) => friend.id === id)?.name ?? "";

  if (!friends.length) {
    return (
      <p className="of-empty of-glass">
        <PartyPopper size={20} strokeWidth={1.8} aria-hidden="true" />
        {t("ui.otomeForge.hangouts.noFriends")}
      </p>
    );
  }
  return (
    <div className="of-hangouts">
      {view.ended ? null : (
        <button type="button" className="of-button of-button--primary" onClick={() => setPlanning("new")}>
          <PartyPopper size={16} strokeWidth={2} aria-hidden="true" />
          {t("ui.otomeForge.hangouts.plan")}
        </button>
      )}
      {hangouts.isError ? (
        <p className="of-error" role="alert">
          {otome.errorMessage(hangouts.error)}
        </p>
      ) : !hangouts.data ? (
        <p className="of-hint" role="status">
          {t("ui.otomeForge.hangouts.loading")}
        </p>
      ) : hangouts.data.hangouts.length ? (
        <ul className="of-date-history">
          {hangouts.data.hangouts.map((entry) => (
            <HangoutRow
              key={entry.key}
              runKey={runKey}
              view={view}
              entry={entry}
              names={(entry.friendStory?.friends ?? []).map(nameOf).filter(Boolean)}
              onOpen={() => onOpenStory(entry.key)}
            />
          ))}
        </ul>
      ) : (
        <p className="of-empty of-glass">{t("ui.otomeForge.hangouts.none")}</p>
      )}
      {planning ? (
        <PlanHangout
          runKey={runKey}
          view={view}
          free={hangouts.data?.free ?? friends.map((friend) => friend.id)}
          invite={planning === "new" ? null : planning}
          onClose={() => {
            setPlanning(null);
            onInviteDone?.();
          }}
          onPlanned={(key) => {
            setPlanning(null);
            onInviteDone?.();
            onOpenStory(key);
          }}
        />
      ) : null}
    </div>
  );
}

function HangoutRow({
  runKey,
  view,
  entry,
  names,
  onOpen,
}: {
  runKey: string;
  view: RunView;
  entry: HangoutEntry;
  names: string[];
  onOpen: () => void;
}) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const queryClient = useQueryClient();
  const first = (view.friends ?? []).find((friend) => friend.id === entry.friendStory?.friends[0]);
  const art: Paint | undefined = entry.friendStory?.memento?.art;
  // As a date's keepsake: Ask before painting confirms first, and the Engine's prompt review shows the prompt.
  const { painting, error, tap, dialogs } = usePaintOnTap({
    path: `${runPath(runKey)}/hangouts/${encodeURIComponent(entry.key)}/memento`,
    art,
    ask: view.world.images.ask,
    onSettled: () => void queryClient.invalidateQueries({ queryKey: hangoutsKey(runKey) }),
    askTitle: t("ui.otomeForge.hangouts.mementoAskTitle"),
    askText: t("ui.otomeForge.hangouts.mementoAskText", { names: names.join(", ") }),
    subject: t("ui.otomeForge.hangouts.mementoSubject", { names: names.join(", ") }),
  });
  return (
    <li
      className="of-album-date of-hangout"
      style={first ? ({ "--of-li-accent": accentOf(first) } as CSSProperties) : undefined}
    >
      <div className="of-chapter-head">
        {first ? <Avatar name={first.name} url={first.portrait} accent={accentOf(first)} size={34} /> : null}
        <div className="of-chapter-heading">
          <p className="of-chapter-eyebrow">{t("ui.otomeForge.hangouts.with", { names: names.join(", ") })}</p>
          <h3 className="of-chapter-title">{entry.title || t("ui.otomeForge.story.untitled")}</h3>
        </div>
        <span className="of-badge of-badge--soft">
          {t(entry.state === "done" ? "ui.otomeForge.story.stateDone" : "ui.otomeForge.story.stateInProgress")}
        </span>
      </div>
      {art?.state === "ready" && art.url ? (
        <img
          className="of-hangout-memento"
          src={art.url}
          alt={t("ui.otomeForge.hangouts.mementoAlt", { title: entry.title })}
        />
      ) : null}
      <div className="of-inline-actions">
        <button type="button" className="of-button of-button--quiet of-glass of-button--small" onClick={onOpen}>
          <BookOpen size={14} strokeWidth={2} aria-hidden="true" />
          {t(entry.state === "done" ? "ui.otomeForge.hangouts.readAgain" : "ui.otomeForge.hangouts.continue")}
        </button>
        {entry.state === "done" &&
        entry.memento &&
        view.world.images.connectionId &&
        art?.state !== "ready" &&
        !view.ended ? (
          <PaintButton
            art={art}
            painting={painting}
            onTap={tap}
            labels={{
              paint: t("ui.otomeForge.hangouts.mementoPaint"),
              retry: t("ui.otomeForge.hangouts.mementoRetry"),
              painting: t("ui.otomeForge.hangouts.mementoPainting"),
            }}
          />
        ) : null}
        {entry.state === "done" && entry.memento && !art && view.world.images.connectionId ? (
          <CostHint images={1} />
        ) : null}
      </div>
      {error ? (
        <p className="of-error" role="alert">
          {otome.errorMessage(error)}
        </p>
      ) : null}
      {art?.state === "failed" && art.error ? <p className="of-hint">{art.error}</p> : null}
      {dialogs}
    </li>
  );
}

function PlanHangout({
  runKey,
  view,
  free,
  invite,
  onClose,
  onPlanned,
}: {
  runKey: string;
  view: RunView;
  free: readonly LiId[];
  invite: HangoutInvite | null;
  onClose: () => void;
  onPlanned: (key: string) => void;
}) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const queryClient = useQueryClient();
  const wardrobe = useWardrobe(runKey);
  const friends = (view.friends ?? []).filter((friend) => free.includes(friend.id));
  const [chosen, setChosen] = useState<LiId[]>(invite ? [invite.friend] : []);
  const [place, setPlace] = useState<PlacePick | null>(invite ? { place: PARTNER_CHOICE } : null);
  const [herLook, setHerLook] = useState<string | null>(null);
  const [topic, setTopic] = useState("");
  const look = herLook ?? wornDateLook(wardrobe.data?.me);
  const firstName = (view.friends ?? []).find((friend) => friend.id === chosen[0])?.name ?? "";
  const ready = chosen.length > 0 && !!place;
  const toggle = (id: LiId) => {
    if (invite && id === invite.friend) return;
    setChosen((current) => (current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]));
  };
  const plan = async (signal: AbortSignal) => {
    const where =
      place!.place === "story" && place!.storyPlace ? `story:${place!.storyPlace.name}` : String(place!.place);
    const { chapter } = await otome.post<{ chapter: ChapterView }>(
      `${runPath(runKey)}/hangouts`,
      {
        friends: chosen,
        place: where,
        herLook: look || BASE_LOOK,
        ...(invite ? { invite: { message: invite.message } } : {}),
        ...(topic.trim() ? { topic: topic.trim() } : {}),
      },
      { signal },
    );
    if (signal.aborted) return chapter.key;
    void queryClient.invalidateQueries({ queryKey: hangoutsKey(runKey) });
    void queryClient.invalidateQueries({ queryKey: storyQueryKey(runKey) });
    void queryClient.invalidateQueries({ queryKey: runQueryKey(runKey) });
    return chapter.key;
  };
  return (
    <PlanDialog
      runKey={runKey}
      title={t("ui.otomeForge.hangouts.planTitle")}
      go={t("ui.otomeForge.hangouts.go")}
      planning={t("ui.otomeForge.hangouts.planning")}
      cost={t("ui.otomeForge.hangouts.planCost")}
      ready={ready}
      plan={plan}
      onClose={onClose}
      onPlanned={onPlanned}
    >
      <WhoTiles legend={t("ui.otomeForge.hangouts.who")} people={friends} chosen={chosen} onToggle={toggle} />
      <PlacePicker
        partnerName={firstName || t("ui.otomeForge.hangouts.them")}
        storyPlaces={paintedPlaces(view.world)}
        value={place}
        onChange={setPlace}
        legend={t("ui.otomeForge.hangouts.where")}
      />
      <LookPicker
        partner={null}
        player={view.player}
        herLooks={wardrobe.data?.me}
        hisLook={BASE_LOOK}
        herLook={look}
        onChange={(next) => setHerLook(next.herLook)}
      />
      <TextField
        label={t("ui.otomeForge.hangouts.topic")}
        value={topic}
        onChange={setTopic}
        max={HANGOUT_TOPIC_MAX}
        rows={3}
        hint={t("ui.otomeForge.hangouts.topicHint")}
        counter
      />
      <p className="of-hint">
        <ImageIcon size={14} strokeWidth={2} aria-hidden="true" /> {t("ui.otomeForge.hangouts.mementoNote")}
      </p>
    </PlanDialog>
  );
}

interface PlanDialogProps {
  runKey: string;
  title: string;
  /** The button that plans it, and what shows while the plan is written. */
  go: string;
  planning: string;
  /** What planning costs and what it pays, above the choices. */
  cost: string;
  ready: boolean;
  /** Writes the plan and returns the chapter key, or the accepted background plan's id. */
  plan: (signal: AbortSignal) => Promise<string>;
  /** The date planner keeps working after the dialog closes. Only the Dates screen can cancel it. */
  background?: boolean;
  /** After a failed plan, with its error (shown in the dialog). */
  onFailed?: (error: unknown) => void;
  onClose: () => void;
  onPlanned: (key: string) => void;
  /** The choices. */
  children: ReactNode;
}

/**
 * A plan's dialog: its cost, an error, the choices, and the button that plans it. Close while a plan is being written
 * stops a hangout. A player invitation (#3034) closes as soon as the server accepts the plan.
 */
export function PlanDialog({
  runKey,
  title,
  go,
  planning,
  cost,
  ready,
  plan,
  background,
  onFailed,
  onClose,
  onPlanned,
  children,
}: PlanDialogProps) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const abortRef = useRef<AbortController | null>(null);
  const submit = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const key = await plan(controller.signal);
      if (controller.signal.aborted) return;
      onPlanned(key);
    } catch (failure) {
      if (controller.signal.aborted) return;
      setError(failure);
      setBusy(false);
      onFailed?.(failure);
    }
  };
  const close = () => {
    if (busy) {
      abortRef.current?.abort();
      if (!background) void cancelStoryWork(otome.post, runKey);
    }
    onClose();
  };
  return (
    <Dialog
      wide
      title={title}
      onClose={close}
      actions={
        <>
          <button type="button" className="of-button of-button--quiet of-glass" onClick={close}>
            {t("ui.otomeForge.home.close")}
          </button>
          <button
            type="button"
            className="of-button of-button--primary"
            disabled={!ready || busy}
            onClick={() => void submit()}
          >
            {go}
          </button>
        </>
      }
    >
      {busy ? (
        <p className="of-hint of-planning" role="status">
          {planning}
        </p>
      ) : (
        <>
          <p className="of-hint">{cost}</p>
          {error ? (
            <p className="of-error" role="alert">
              {otome.errorMessage(error)}
            </p>
          ) : null}
          {children}
        </>
      )}
    </Dialog>
  );
}

/**
 * Who comes: a tile for each of them to pick or let go. One `away` gives a reason for (#2933: a love interest who
 * needs space, or one taken this week) shows it under their name and can't be picked.
 */
export function WhoTiles({
  legend,
  people,
  chosen,
  onToggle,
  away,
}: {
  legend: string;
  people: ReadonlyArray<RunFriendView | RunLiView>;
  chosen: readonly LiId[];
  onToggle: (id: LiId) => void;
  away?: (id: LiId) => string | null;
}) {
  return (
    <fieldset className="of-field">
      <legend>{legend}</legend>
      <ul className="of-tiles" aria-label={legend}>
        {people.map((person) => {
          const picked = chosen.includes(person.id);
          const why = away?.(person.id) ?? null;
          return (
            <li key={person.id}>
              <button
                type="button"
                className="of-tile of-glass"
                data-checked={picked}
                aria-pressed={picked}
                aria-disabled={why ? true : undefined}
                title={person.name}
                onClick={() => {
                  if (!why) onToggle(person.id);
                }}
              >
                <Avatar name={person.name} url={person.portrait} accent={accentOf(person)} />
                <span className="of-tile-name">{person.name}</span>
                {why ? <span className="of-tile-title">{why}</span> : null}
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
    </fieldset>
  );
}
