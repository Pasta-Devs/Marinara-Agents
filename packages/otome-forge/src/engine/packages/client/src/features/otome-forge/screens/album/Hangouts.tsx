// Otome Hearth: Album → Hangouts (#2458), the hangouts with her friends, and a new one
// GET /runs/:run/hangouts lists them, newest first: each opens in the reader (to finish or read again), and a finished
// one offers its memento (POST .../memento, one image, on the tap; the prompt review first when the Engine reviews
// prompts). A friend's invitation in Messages opens PlanHangout with them chosen. The Album follows both
// Hangouts and Dates across screens. Only the matching plan's Cancel button can stop one after acceptance.
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { BookOpen, Check, Image as ImageIcon, PartyPopper } from "lucide-react";
import { useOtomeApi } from "../../api";
import { Avatar } from "../../components/Avatar";
import { CostHint } from "../../components/CostHint";
import { Dialog } from "../../components/Dialog";
import { PaintButton, usePaintOnTap } from "../../components/PaintOnTap";
import { datesQueryKey, hangoutsKey, usePlanList } from "../../hooks/use-items";
import { runPath, storyQueryKey } from "../../hooks/use-reader";
import { runQueryKey } from "../../hooks/use-run";
import { accentOf } from "../../lib/accent";
import type {
  BackgroundPlan,
  ChapterView,
  LiId,
  Paint,
  RunFriendView,
  RunLiView,
  RunView,
} from "../../shared/api-types";
import { isIntimateCostume } from "../../shared/costumes";
import { BASE_LOOK, PARTNER_CHOICE } from "../../shared/dates";
import { HANGOUT_TOPIC_MAX } from "../../shared/friends";
import { useNames } from "../dates/DateNight";
import { threadQueryKey } from "../phone/PhoneScreen";
import { LookPicker, wornDateLook } from "../dates/LookPicker";
import { PlacePicker, type PlacePick } from "../dates/PlacePicker";
import { TextField } from "../setup/parts";
import { useWardrobe } from "../wardrobe/Wardrobe";

/** A hangout as the tab lists it (GET /runs/:run/hangouts). */
type HangoutEntry = ChapterView & { state: "done" | "in-progress"; memento: boolean };

/** A friend's invitation to hang out, accepted from Messages: who asked, and their message. */
export interface HangoutInvite {
  friend: LiId;
  message: string;
}

type HangoutsView = {
  hangouts: HangoutEntry[];
  free: LiId[];
  plan?: BackgroundPlan;
  invitation?: "pending" | "closed" | "unavailable";
};
type HangoutDraft = { friends: LiId[]; invite: HangoutInvite | null; place: PlacePick; look: string; topic: string };
const draftKey = (runKey: string, id: string) => [...runQueryKey(runKey), "hangout-draft", id] as const;

function refreshHangout(client: QueryClient, runKey: string, cast: LiId[]) {
  void client.invalidateQueries({ queryKey: storyQueryKey(runKey) });
  void client.invalidateQueries({ queryKey: runQueryKey(runKey) });
  // An invitation belongs to the first friend and is accepted only when the chapter is saved.
  if (cast[0]) void client.invalidateQueries({ queryKey: threadQueryKey(runKey, cast[0]) });
}

export function useHangouts(runKey: string, watch?: RunView) {
  return usePlanList<HangoutsView>(
    runKey,
    "hangouts",
    watch,
    (data) => data.hangouts.some((entry) => entry.friendStory?.memento?.art.state === "pending"),
    refreshHangout,
  );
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
  const queryClient = useQueryClient();
  const names = useNames();
  const [dialog, setDialog] = useState<"new" | HangoutDraft | null>(null);
  const draft = dialog === "new" ? null : dialog;
  const plan = hangouts.data?.plan;
  const pending = plan?.state === "planning";
  // A second invitation during planning must not open over a game or resubmit when the first plan finishes.
  useEffect(() => {
    if (!pending) return;
    setDialog(null);
    if (invite) onInviteDone?.();
  }, [pending, invite, onInviteDone]);
  // A conflict may be a temporary save failure. Retry the original invitation unless Messages shows it closed.
  const saved =
    plan?.state === "failed" ? queryClient.getQueryData<HangoutDraft>(draftKey(runKey, plan.id)) : undefined;
  const retry = async () => {
    if (!saved || !plan) return;
    if (saved.invite) {
      // The reply may have changed in another tab, or be older than the cached Messages page.
      const fresh = await hangouts.refetch();
      if (!fresh.isSuccess) return;
      const { plan: latest, invitation, free } = fresh.data;
      if (!latest) {
        // Messages confirmed that the Hangout was already saved. It now has a Continue button.
        refreshHangout(queryClient, runKey, plan.cast);
        return;
      }
      if (latest.id !== plan.id || invitation === "unavailable") return;
      if (invitation === "closed" || !free.includes(saved.invite.friend)) {
        setDialog({ ...saved, invite: null });
        return;
      }
    }
    setDialog(saved);
  };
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
        <>
          <button
            type="button"
            className="of-button of-button--primary"
            disabled={pending || !hangouts.data}
            onClick={() => setDialog("new")}
          >
            <PartyPopper size={16} strokeWidth={2} aria-hidden="true" />
            {t("ui.otomeForge.hangouts.plan")}
          </button>
          {plan ? (
            <PlanStatus
              runKey={runKey}
              list="hangouts"
              plan={plan}
              names={names(plan.cast.map(nameOf).filter(Boolean))}
              {...(saved ? { onRetry: () => void retry(), checking: hangouts.isFetching } : {})}
            />
          ) : null}
          {hangouts.data?.invitation === "unavailable" ? (
            <p className="of-hint" role="status">
              {t("ui.otomeForge.hangouts.checkInvite")}
            </p>
          ) : null}
        </>
      )}
      {hangouts.isError ? (
        <>
          <p className="of-error" role="alert">
            {otome.errorMessage(hangouts.error)}
          </p>
          <button type="button" className="of-button of-button--quiet of-glass" onClick={() => void hangouts.refetch()}>
            {t("ui.otomeForge.common.retry")}
          </button>
        </>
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
      ) : !plan ? (
        <p className="of-empty of-glass">{t("ui.otomeForge.hangouts.none")}</p>
      ) : null}
      {!view.ended && !pending && hangouts.data && (dialog || invite) ? (
        <PlanHangout
          runKey={runKey}
          view={view}
          free={hangouts.data.free}
          draft={draft}
          invite={draft?.invite ?? invite ?? null}
          onClose={() => {
            setDialog(null);
            onInviteDone?.();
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
  draft,
  onClose,
}: {
  runKey: string;
  view: RunView;
  free: readonly LiId[];
  invite: HangoutInvite | null;
  draft: HangoutDraft | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const queryClient = useQueryClient();
  const wardrobe = useWardrobe(runKey);
  const friends = (view.friends ?? []).filter((friend) => free.includes(friend.id));
  const [picked, setPicked] = useState<LiId[]>(draft?.friends ?? (invite ? [invite.friend] : []));
  const chosen = picked.filter((li) => free.includes(li));
  const [place, setPlace] = useState<PlacePick | null>(draft?.place ?? (invite ? { place: PARTNER_CHOICE } : null));
  const [herLook, setHerLook] = useState<string | null>(draft?.look ?? null);
  const [topic, setTopic] = useState(draft?.topic ?? "");
  // #3150: no intimate costume while a child comes along (the server refuses one too).
  const child = friends.some((friend) => friend.child && chosen.includes(friend.id));
  const looks = child ? wardrobe.data?.me.filter((entry) => !isIntimateCostume(entry.id)) : wardrobe.data?.me;
  const look = herLook && !(child && isIntimateCostume(herLook)) ? herLook : wornDateLook(looks);
  const firstName = (view.friends ?? []).find((friend) => friend.id === chosen[0])?.name ?? "";
  const ready = chosen.length > 0 && !!place && (!invite || chosen[0] === invite.friend);
  const toggle = (id: LiId) => {
    if (invite && id === invite.friend) return;
    setPicked((current) => (current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]));
  };
  const plan = async () => {
    const where =
      place!.place === "story" && place!.storyPlace ? `story:${place!.storyPlace.name}` : String(place!.place);
    const result = await otome.post<{ plan: BackgroundPlan } | { chapter: ChapterView }>(
      `${runPath(runKey)}/hangouts`,
      {
        background: true,
        friends: chosen,
        place: where,
        herLook: look || BASE_LOOK,
        ...(invite ? { invite: { message: invite.message } } : {}),
        ...(topic.trim() ? { topic: topic.trim() } : {}),
      },
    );
    const queryKey = hangoutsKey(runKey);
    await queryClient.cancelQueries({ queryKey });
    if ("plan" in result) {
      // Retain the form only in this page's cache, separate from the public planning status.
      queryClient.setQueryData<HangoutDraft>(draftKey(runKey, result.plan.id), {
        friends: chosen,
        invite,
        place: place!,
        look,
        topic,
      });
      queryClient.setQueryData<HangoutsView>(queryKey, (before) => before && { ...before, plan: result.plan });
    } else {
      // An already accepted invitation, or an older server that finished the plan synchronously.
      refreshHangout(queryClient, runKey, chosen);
    }
    void queryClient.invalidateQueries({ queryKey });
  };
  return (
    <PlanDialog
      title={t("ui.otomeForge.hangouts.planTitle")}
      go={t("ui.otomeForge.hangouts.go")}
      planning={t("ui.otomeForge.hangouts.planning")}
      cost={t("ui.otomeForge.hangouts.planCost")}
      ready={ready}
      plan={plan}
      onClose={onClose}
      onFailed={() => void queryClient.invalidateQueries({ queryKey: hangoutsKey(runKey) })}
    >
      <WhoTiles legend={t("ui.otomeForge.hangouts.who")} people={friends} chosen={chosen} onToggle={toggle} />
      <PlacePicker
        partnerName={firstName || t("ui.otomeForge.hangouts.them")}
        world={view.world}
        value={place}
        onChange={setPlace}
        legend={t("ui.otomeForge.hangouts.where")}
      />
      <LookPicker
        partner={null}
        player={view.player}
        herLooks={looks}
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

/** Dates and Hangouts have independent plans. A late Cancel carries only the id the player saw. */
export function PlanStatus({
  runKey,
  list,
  plan,
  names,
  onRetry,
  checking,
}: {
  runKey: string;
  list: "dates" | "hangouts";
  plan: BackgroundPlan;
  names: string;
  onRetry?: () => void;
  checking?: boolean;
}) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const queryClient = useQueryClient();
  const date = list === "dates";
  const cancel = useMutation({
    mutationFn: (id: string) => otome.post(`${runPath(runKey)}/${date ? "dates/planned" : "hangouts"}/cancel`, { id }),
    onSettled: () =>
      void queryClient.invalidateQueries({ queryKey: date ? datesQueryKey(runKey) : hangoutsKey(runKey) }),
  });
  if (plan.state === "failed")
    return (
      <>
        <p className="of-error" role="alert">
          {t(date ? "ui.otomeForge.album.datesInviteFailed" : "ui.otomeForge.hangouts.failed", { names })}{" "}
          {otome.stepErrorMessage(plan.code)}
        </p>
        {onRetry ? (
          <button type="button" className="of-button of-button--quiet of-glass" disabled={checking} onClick={onRetry}>
            {t("ui.otomeForge.common.retry")}
          </button>
        ) : null}
      </>
    );
  return (
    <>
      <p id={date ? "of-album-dates-invite-hint" : undefined} role="status" className="of-hint">
        {t(date ? "ui.otomeForge.album.datesInviteBackground" : "ui.otomeForge.hangouts.background", { names })}
      </p>
      <button
        type="button"
        className="of-button of-button--quiet of-glass"
        disabled={cancel.isPending}
        onClick={() => cancel.mutate(plan.id)}
      >
        {t("ui.otomeForge.reader.cancel")}
      </button>
      {cancel.error && cancel.variables === plan.id ? (
        <p className="of-error" role="alert">
          {otome.errorMessage(cancel.error)}
        </p>
      ) : null}
    </>
  );
}

interface PlanDialogProps {
  title: string;
  go: string;
  planning: string;
  cost: string;
  ready: boolean;
  plan: () => Promise<void>;
  onFailed?: (error: unknown) => void;
  onClose: () => void;
  children: ReactNode;
}

/** Submit once. Only a mounted dialog closes on acceptance. Leaving never cancels a server plan. */
export function PlanDialog({ title, go, planning, cost, ready, plan, onFailed, onClose, children }: PlanDialogProps) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const { mutate, isPending: busy, error } = useMutation({ mutationFn: plan, onError: onFailed });
  return (
    <Dialog
      wide
      title={title}
      onClose={onClose}
      actions={
        <>
          <button type="button" className="of-button of-button--quiet of-glass" onClick={onClose}>
            {t("ui.otomeForge.home.close")}
          </button>
          <button
            type="button"
            className="of-button of-button--primary"
            disabled={!ready || busy}
            onClick={() => mutate(undefined, { onSuccess: onClose })}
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
