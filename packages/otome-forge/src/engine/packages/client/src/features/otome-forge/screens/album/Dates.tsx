// Otome Hearth: the Album's Dates (#2303). The dates won on Wish's Dates banner, newest first: each with its stars, its
// place and scenes, its premise, and who has been on it; Plan a date opens it in the date screen to choose who's
// coming (C/screens/dates/DateNight.tsx, `{item}`). A date won and not looked at yet has a dot, and opening it lets it
// go (useMarkSeen). Then the earlier evenings, Date Night's from before #2303: one not counted yet goes on (`{key}`),
// a counted one reads again, each with its keepsake when one was painted. A won date shows its place (a 5★'s is its
// banner's art; a 4★'s is painted on its first open), and one with no picture yet offers Paint it, as Wish does.
// Route: GET /runs/:run/dates (S/routes/dates.ts), the same view the date screen reads.
// #2933: above them, Invite on a date opens the plan dialog (Hangouts.tsx PlanDialog): who comes (one love interest or
// more; one taken on a date she planned this week, or who needs space, shows why and can't come), where (one of Date
// Night's places or a painted one, never "they choose"), her look, a gift, and what they do in her own words. It plans
// the date in the background (#3034), then offers Play date here. With everyone taken this week the
// button waits for Monday: a press reads the list again first, so a tab left open into a new week still opens it. The
// dates she planned have their own list, as the earlier evenings are listed. "No dates yet" shows only when the tab
// has no dates at all.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { BookOpen, CalendarHeart, Heart, MapPin, Paintbrush, RotateCcw, Wine } from "lucide-react";
import { useOtomeApi } from "../../api";
import { Avatar } from "../../components/Avatar";
import { CostHint, usePaintsByItself } from "../../components/CostHint";
import { runPath } from "../../hooks/use-reader";
import { runQueryKey } from "../../hooks/use-run";
import {
  datesQueryKey,
  imagesOn,
  needsOpen,
  paintWaits,
  useMarkSeen,
  wardrobeQueryKey,
  type ItemActions,
} from "../../hooks/use-items";
import { accentOf } from "../../lib/accent";
import type { LiId, RunView } from "../../shared/api-types";
import { datePlacePaintable, type ItemView } from "../../shared/wish";
import { BASE_LOOK, dateCast, type DateEntry, type DatePlanning, type DatesView } from "../../shared/dates";
import { HANGOUT_TOPIC_MAX } from "../../shared/friends";
import type { GiftId } from "../../shared/shop";
import {
  GiftPicker,
  OUTCOME_SHORT_KEYS,
  giftsToBring,
  refreshPlannedDate,
  useDates,
  useNames,
  type DateOpen,
} from "../dates/DateNight";
import { usePlay } from "../dates/DatesHub";
import { LookPicker, wornDateLook } from "../dates/LookPicker";
import { PlacePicker, paintedPlaces, type PlacePick } from "../dates/PlacePicker";
import { TextField } from "../setup/parts";
import { useWardrobe } from "../wardrobe/Wardrobe";
import { RarityStars } from "../wish/TenPullGrid";
import { PlanDialog, WhoTiles } from "./Hangouts";

interface DatesProps {
  runKey: string;
  view: RunView;
  /** The Album's item actions: a date's first open (which paints its place) and a tap that paints it again. */
  actions: ItemActions;
  onOpenDate: (open: DateOpen) => void;
}

// Keep a draft for retry in this tab only. Never return the player's words in the public dates list.
interface DateDraft {
  cast: LiId[];
  place: PlacePick;
  look: string;
  gift: GiftId | null;
  text: string;
}

const draftKey = (runKey: string, id: string) => [...runQueryKey(runKey), "date-draft", id] as const;

export function Dates({ runKey, view, actions, onOpenDate }: DatesProps) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const names = useNames();
  const dates = useDates(runKey);
  const markSeen = useMarkSeen(runKey);
  const [inviting, setInviting] = useState<"new" | DateDraft | null>(null);
  const queryClient = useQueryClient();
  const cancel = useMutation({
    mutationFn: (id: string) => otome.post(`${runPath(runKey)}/dates/planned/cancel`, { id }),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: datesQueryKey(runKey) }),
  });
  const namesOf = (entry: Pick<DateEntry, "li" | "second" | "cast">) =>
    names(dateCast(entry).flatMap((li) => view.lis.filter((item) => item.id === li).map((item) => item.name)));

  if (!dates.data) {
    return dates.isError ? (
      <div className="of-panel of-panel--center of-card of-glass" role="alert">
        <p className="of-error">{otome.errorMessage(dates.error)}</p>
        <button type="button" className="of-button of-button--quiet of-glass" onClick={() => void dates.refetch()}>
          <RotateCcw size={16} strokeWidth={2} aria-hidden="true" />
          {t("ui.otomeForge.common.retry")}
        </button>
      </div>
    ) : (
      <p className="of-hint" role="status">
        {t("ui.otomeForge.common.loading")}
      </p>
    );
  }

  const { pulled, free, plan } = dates.data;
  const planning = plan?.state === "planning";
  const company = plan
    ? names(plan.cast.flatMap((id) => view.lis.filter((li) => li.id === id).map((li) => li.name)))
    : "";
  const listed = [...dates.data.open, ...dates.data.dates];
  // #2933: the dates she planned, then Date Night's evenings (no item behind them): each those not counted yet, then
  // the counted ones, newest first.
  const planned = listed.filter((entry) => entry.planned);
  const earlier = listed.filter((entry) => !entry.item && !entry.planned);
  const row = (entry: DateEntry) => (
    <DateRow key={entry.key} view={view} entry={entry} names={namesOf(entry)} onOpen={onOpenDate} />
  );
  return (
    <div className="of-album-dates">
      {/* #2459: an ended story plans nothing. */}
      {view.ended ? null : (
        <div className="of-album-date-invite">
          <button
            type="button"
            className="of-button of-button--primary"
            aria-disabled={planning || !free.length}
            aria-describedby="of-album-dates-invite-hint"
            onClick={() => {
              if (planning) return;
              if (free.length) {
                setInviting("new");
                return;
              }
              // Everyone was taken when the list was read; a new week may have begun since.
              void dates.refetch().then(({ data }) => {
                if (data?.free.length && data.plan?.state !== "planning") setInviting("new");
              });
            }}
          >
            <CalendarHeart size={16} strokeWidth={2} aria-hidden="true" />
            {t("ui.otomeForge.album.datesInvite")}
          </button>
          {planning ? (
            <>
              <p id="of-album-dates-invite-hint" role="status" className="of-hint">
                {t("ui.otomeForge.album.datesInviteBackground", { names: company })}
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
          ) : (
            <p id="of-album-dates-invite-hint" className="of-hint">
              {free.length ? t("ui.otomeForge.album.datesInviteHint") : t("ui.otomeForge.album.datesInviteWeek")}
            </p>
          )}
          {plan?.state === "failed" ? (
            <>
              <p className="of-error" role="alert">
                {t("ui.otomeForge.album.datesInviteFailed", { names: company })} {otome.stepErrorMessage(plan.code)}
              </p>
              {free.length ? (
                <button
                  type="button"
                  className="of-button of-button--quiet of-glass"
                  onClick={() => setInviting(queryClient.getQueryData<DateDraft>(draftKey(runKey, plan.id)) ?? "new")}
                >
                  {t("ui.otomeForge.common.retry")}
                </button>
              ) : null}
            </>
          ) : null}
        </div>
      )}
      {!plan && !pulled.length && !earlier.length && !planned.length ? (
        <p className="of-empty of-glass">
          <Wine size={20} strokeWidth={1.8} aria-hidden="true" />
          {t("ui.otomeForge.album.datesEmpty")}
        </p>
      ) : null}
      {planned.length ? (
        <section aria-labelledby="of-album-dates-planned">
          <h2 id="of-album-dates-planned" className="of-album-stickers-title">
            {t("ui.otomeForge.album.datesPlanned")}
          </h2>
          <ul className="of-date-history">{planned.map(row)}</ul>
        </section>
      ) : null}
      {pulled.length ? (
        <section aria-labelledby="of-album-dates-won">
          <h2 id="of-album-dates-won" className="of-album-stickers-title">
            {t("ui.otomeForge.album.datesWon")}
          </h2>
          <ul className="of-date-history">
            {pulled.map(({ item, playedBy, new: fresh }) => (
              <li key={item.id} className="of-album-date">
                {/* #2303: its place, painted when the date is first opened (a 5★'s is its banner's art). */}
                {item.art?.state === "ready" && item.art.url ? (
                  <img className="of-album-date-art" src={item.art.url} alt="" loading="lazy" />
                ) : null}
                <span className="of-date-memory-text">
                  <span className="of-date-memory-title">
                    <RarityStars rarity={item.rarity} /> {item.title}
                    {fresh ? (
                      <span className="of-tab-dot of-new-dot">
                        <span className="of-visually-hidden">{t("ui.otomeForge.common.hasNew")}</span>
                      </span>
                    ) : null}
                  </span>
                  <span className="of-hint of-album-date-place">
                    <MapPin size={12} strokeWidth={2} aria-hidden="true" />
                    <span>
                      {t("ui.otomeForge.wish.datePlace", { place: item.place?.name ?? "", count: item.scenes ?? 1 })}
                    </span>
                  </span>
                  {item.premise ? <span className="of-body">{item.premise}</span> : null}
                  <span className="of-album-date-who">
                    {playedBy.length ? (
                      <>
                        {playedBy.flatMap((li) =>
                          view.lis
                            .filter((entry) => entry.id === li)
                            .map((entry) => (
                              <Avatar
                                key={li}
                                name={entry.name}
                                url={entry.portrait}
                                accent={accentOf(entry)}
                                size={22}
                              />
                            )),
                        )}
                        <span className="of-hint">
                          {t("ui.otomeForge.album.datesBeen", { names: namesOf({ li: "", cast: playedBy }) })}
                        </span>
                      </>
                    ) : (
                      <span className="of-hint">{t("ui.otomeForge.album.datesNotYet")}</span>
                    )}
                  </span>
                </span>
                <span className="of-album-date-actions">
                  <DatePlacePaint item={item} view={view} actions={actions} />
                  <button
                    type="button"
                    className="of-button of-button--primary of-button--small"
                    aria-label={t("ui.otomeForge.album.datesPlanLabel", { title: item.title })}
                    onClick={() => {
                      if (fresh) markSeen(item.id);
                      onOpenDate({ item: item.id });
                    }}
                  >
                    <Heart size={14} strokeWidth={2} fill="currentColor" aria-hidden="true" />
                    {t("ui.otomeForge.album.datesPlan")}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {earlier.length ? (
        <section aria-labelledby="of-album-dates-earlier">
          <h2 id="of-album-dates-earlier" className="of-album-stickers-title">
            {t("ui.otomeForge.album.datesEarlier")}
          </h2>
          <p className="of-hint">{t("ui.otomeForge.album.datesEarlierHint")}</p>
          <ul className="of-date-history">{earlier.map(row)}</ul>
        </section>
      ) : null}
      {inviting ? (
        <PlanDate
          runKey={runKey}
          view={view}
          free={free}
          draft={inviting === "new" ? null : inviting}
          onClose={() => setInviting(null)}
        />
      ) : null}
    </div>
  );
}

/** A date not won from Wish (#2933: one she planned, or an earlier evening): Continue or Read again, in the date screen. */
function DateRow({
  view,
  entry,
  names,
  onOpen,
}: {
  view: RunView;
  entry: DateEntry;
  names: string;
  onOpen: (open: DateOpen) => void;
}) {
  const { t } = useTranslation();
  const keepsake = entry.keepsake?.state === "ready" ? entry.keepsake.url : undefined;
  const first = view.lis.find((li) => li.id === entry.li);
  const counted = entry.state === "finished";
  const action = counted
    ? t("ui.otomeForge.dateNight.playReadAgain")
    : entry.ready
      ? t("ui.otomeForge.album.datesPlay")
      : t("ui.otomeForge.dateNight.playContinue");
  return (
    <li className="of-album-date">
      {keepsake ? (
        <img className="of-album-date-art" src={keepsake} alt="" loading="lazy" />
      ) : first ? (
        <Avatar name={first.name} url={first.portrait} accent={accentOf(first)} size={48} />
      ) : null}
      <span className="of-date-memory-text">
        <span className="of-date-memory-title">{entry.title}</span>
        <span className="of-hint">
          {[t("ui.otomeForge.dateNight.playWith", { names }), entry.placeName].filter(Boolean).join(" · ")}
        </span>
      </span>
      <span className="of-album-date-actions">
        {entry.outcome ? <span className="of-badge of-badge--soft">{t(OUTCOME_SHORT_KEYS[entry.outcome])}</span> : null}
        <button
          type="button"
          className="of-button of-button--quiet of-glass of-button--small"
          aria-label={t("ui.otomeForge.dateNight.playOpenLabel", {
            action,
            names: entry.title,
          })}
          onClick={() => onOpen({ key: entry.key })}
        >
          <BookOpen size={14} strokeWidth={2} aria-hidden="true" />
          {action}
        </button>
      </span>
    </li>
  );
}

/**
 * #2933: Invite on a date: who comes (`free` this week, and not needing space), where, her look, a gift and what they
 * do, then POST /runs/:run/dates/planned. After acceptance the plan belongs to the run, not the dialog.
 */
function PlanDate({
  runKey,
  view,
  free,
  draft,
  onClose,
}: {
  runKey: string;
  view: RunView;
  free: readonly LiId[];
  draft: DateDraft | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const queryClient = useQueryClient();
  const names = useNames();
  const wardrobe = useWardrobe(runKey);
  // #2156: his grievance with her stands, so every date with him waits (as on a won date).
  const play = usePlay(runKey);
  const away = (li: LiId) =>
    play.data?.lis[li]?.held
      ? t("ui.otomeForge.dateNight.companyHeld")
      : free.includes(li)
        ? null
        : t("ui.otomeForge.album.datesInviteTaken");
  const [picked, setPicked] = useState<LiId[]>(draft?.cast ?? []);
  // Anyone whose grievance shows only now (PlayView may arrive later) is let go: nothing sent holds them.
  const chosen = picked.filter((li) => !away(li));
  const [place, setPlace] = useState<PlacePick | null>(draft?.place ?? null);
  const [herLook, setHerLook] = useState<string | null>(draft?.look ?? null);
  const [gift, setGift] = useState<GiftId | null>(draft?.gift ?? null);
  const [plan, setPlan] = useState(draft?.text ?? "");
  const look = herLook ?? wornDateLook(wardrobe.data?.me);
  const gifts = giftsToBring(view.world.content, wardrobe.data?.gifts);
  const given = gifts.some((entry) => entry.id === gift) ? gift : null;
  const together = names(chosen.flatMap((li) => view.lis.filter((item) => item.id === li).map((item) => item.name)));
  const ready = chosen.length > 0 && !!place;
  const write = async () => {
    const result = await otome.post<{ plan: DatePlanning } | { chapter: { key: string }; date: DateEntry }>(
      `${runPath(runKey)}/dates/planned`,
      {
        background: true,
        cast: chosen,
        place: place!.place,
        ...(place!.storyPlace ? { storyPlace: place!.storyPlace.key } : {}),
        herLook: look || BASE_LOOK,
        ...(given ? { gift: given } : {}),
        ...(plan.trim() ? { plan: plan.trim() } : {}),
      },
    );
    const queryKey = datesQueryKey(runKey);
    await queryClient.cancelQueries({ queryKey });
    // Older servers ignore background and have already saved the date. Reserve the cast even if the refresh fails.
    if ("chapter" in result) {
      queryClient.setQueryData<DatesView>(
        queryKey,
        (before) =>
          before && {
            ...before,
            open: [result.date, ...before.open.filter((entry) => entry.key !== result.chapter.key)],
            free: before.free.filter((li) => !chosen.includes(li)),
          },
      );
      refreshPlannedDate(queryClient, runKey);
      void queryClient.invalidateQueries({ queryKey });
      return result.chapter.key;
    }
    const accepted = result.plan;
    queryClient.setQueryData(draftKey(runKey, accepted.id), {
      cast: chosen,
      place: place!,
      look,
      gift: given,
      text: plan,
    });
    queryClient.setQueryData<DatesView>(queryKey, (before) => before && { ...before, plan: accepted });
    void queryClient.invalidateQueries({ queryKey: datesQueryKey(runKey) });
    return accepted.id;
  };
  return (
    <PlanDialog
      runKey={runKey}
      background
      title={t("ui.otomeForge.album.datesInvite")}
      go={t("ui.otomeForge.album.datesInviteGo")}
      planning={t("ui.otomeForge.album.datesInvitePlanning")}
      cost={t("ui.otomeForge.album.datesInviteCost")}
      ready={ready}
      plan={write}
      // Refused: someone was taken this week or a gift was given meanwhile, so the list and her gifts are read again.
      onFailed={() => {
        void queryClient.invalidateQueries({ queryKey: datesQueryKey(runKey) });
        if (given) void queryClient.invalidateQueries({ queryKey: wardrobeQueryKey(runKey) });
      }}
      onClose={onClose}
      onPlanned={onClose}
    >
      <WhoTiles
        legend={t("ui.otomeForge.album.datesInviteWho")}
        people={view.lis}
        chosen={chosen}
        onToggle={(li) =>
          setPicked((current) => (current.includes(li) ? current.filter((entry) => entry !== li) : [...current, li]))
        }
        away={away}
      />
      <PlacePicker
        partnerName={together || t("ui.otomeForge.hangouts.them")}
        storyPlaces={paintedPlaces(view.world)}
        value={place}
        onChange={setPlace}
        legend={t("ui.otomeForge.album.datesInviteWhere")}
        partnerChoice={false}
      />
      <LookPicker
        partner={null}
        player={view.player}
        herLooks={wardrobe.data?.me}
        hisLook={BASE_LOOK}
        herLook={look}
        onChange={(next) => setHerLook(next.herLook)}
      />
      {gifts.length ? (
        <GiftPicker
          partnerName={together || t("ui.otomeForge.hangouts.them")}
          gifts={gifts}
          value={given}
          onChange={setGift}
          hint={chosen.length > 1 ? t("ui.otomeForge.dateNight.giftHintGroup", { names: together }) : undefined}
        />
      ) : null}
      <TextField
        label={t("ui.otomeForge.album.datesInvitePlan")}
        value={plan}
        onChange={setPlan}
        max={HANGOUT_TOPIC_MAX}
        rows={3}
        hint={t("ui.otomeForge.album.datesInvitePlanHint")}
        counter
      />
    </PlanDialog>
  );
}

/**
 * A won date's place picture, while it has none: Paint it (its first open, which paints it, or a tap that paints a
 * failed or held one again), with its cost and why it failed, or that it is painting. Only a 4★'s: a 5★'s picture is
 * its banner's art, painted on Wish. Nothing without an image connection.
 */
function DatePlacePaint({ item, view, actions }: { item: ItemView; view: RunView; actions: ItemActions }) {
  const { t } = useTranslation();
  const images = imagesOn(view);
  const first = needsOpen(item, images);
  const again = images && datePlacePaintable(item) && paintWaits(item.art);
  const error = actions.errors[item.id];
  // A first open paints at once only without Ask before painting or prompt review; with either it only holds the
  // paint for the next tap, so nothing is painting yet (#2349). A tap on a held or failed one always paints.
  const paintsByItself = usePaintsByItself(view.world.images);
  if (item.art?.state === "pending")
    return (
      <span className="of-hint" role="status">
        {t("ui.otomeForge.wish.painting")}
      </span>
    );
  if (!first && !again) return null;
  const busy = actions.busy.has(item.id);
  return (
    <>
      <CostHint images={1} />
      <button
        type="button"
        className="of-button of-button--quiet of-glass of-button--small"
        aria-label={t("ui.otomeForge.album.datesPaintLabel", { title: item.title })}
        aria-disabled={busy}
        onClick={() => {
          if (!busy) void (first ? actions.open(item) : actions.paintItem(item));
        }}
      >
        <Paintbrush size={14} strokeWidth={2} aria-hidden="true" />
        {t("ui.otomeForge.wish.paint")}
      </button>
      {/* Painting from the tap on, not only once the dates are read again. */}
      {busy && (!first || paintsByItself) ? (
        <span className="of-hint" role="status">
          {t("ui.otomeForge.wish.painting")}
        </span>
      ) : null}
      {error ? (
        <span className="of-notice of-notice--error of-album-date-error" role="alert">
          {error}
        </span>
      ) : null}
    </>
  );
}
