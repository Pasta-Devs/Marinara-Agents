// Otome Hearth: the Album. CGs (newest first: story CGs once seen, Memories' CGs once painted, pair portraits), chat
// stickers (#2044: the protagonist's five and each love interest's unlocked ones, and (#2477) each friend's, cut out),
// Kitty Cards' kittens (hers and each love interest's once painted and cut out, each to save or repaint), Photo
// Shoot photos (#2087: newest first, square, each one viewed, saved or deleted), Tarot night's cards (#2151: each one
// drawn, on its own card face, Cards.tsx), Memories (each one's Character Story or Moment to read, and Snapshots), the
// Love Timeline, favourite lines, the soundtrack (the moods, then each begun chapter's theme), and the Tells journal.
// #3169: a story CG with a film (an animated scene) has a play mark, and its viewer plays it.
// Only what is unlocked is listed; every image saves to the device through the Engine. Everything reads without images
// or audio: a Memory without art shows a quiet card in their colour, and a Tarot card without its picture our own
// emblem.
// The tabs start from Memories, Dates and CGs, and it opens on Memories.
// Route (S/routes/album.ts): GET /runs/:run/album → AlbumView. An unopened Memory is opened here as anywhere else.
// A Memory, Moment or Snapshot won from Wish and not looked at yet has a dot, and so does the Memories tab; opening
// it (from Memories or the Love Timeline) lets it go (useMarkSeen).
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookHeart,
  BookOpen,
  CalendarHeart,
  Camera,
  Cat,
  Eye,
  Heart,
  Images,
  MoonStar,
  Music,
  Paintbrush,
  Quote,
  RotateCcw,
  Sticker as StickerIcon,
  Wine,
  type LucideIcon,
  PartyPopper,
  Play,
} from "lucide-react";
import { useOtomeApi } from "../../api";
import { Dialog } from "../../components/Dialog";
import { CostHint } from "../../components/CostHint";
import {
  albumQueryKey,
  imagesOn,
  invalidateCollection,
  paintWaits,
  useItemActions,
  useMarkSeen,
  type ItemActions,
} from "../../hooks/use-items";
import { useMusicCue } from "../../hooks/use-otome-audio";
import { runPath } from "../../hooks/use-reader";
import { accentOf } from "../../lib/accent";
import { albumMemories, isUnplayedMemory, type MemoryRarityFilter } from "../../lib/album-memories";
import type { RunView } from "../../shared/api-types";
import { normalizeOtomeAudio } from "../../shared/audio";
import { useDates, type DateOpen } from "../dates/DateNight";
import { Dates } from "./Dates";
import { Hangouts, useHangouts, type HangoutInvite } from "./Hangouts";
import { albumKeepsakes } from "../../lib/album-keepsakes";
import { PLAYER_STICKER_OWNER } from "../../shared/stickers";
import type { KittenView } from "../../shared/kitty";
import type { AlbumImage, AlbumMemory, AlbumSticker, AlbumView } from "../../shared/wardrobe";
import { useStickers } from "../phone/StickerPicker";
import { TabList } from "../wish/BannerTabs";
import { RARITY_NAMES } from "../wish/SealedLetter";
import { ItemArt, ItemDetail, PaintReviewDialog, RarityStars, itemPerson, useKindLabel } from "../wish/TenPullGrid";
import { CardGrid, useCardImages } from "./Cards";
import { CgViewer, useFormatAt } from "./CgViewer";
import { Favorites } from "./Favorites";
import { Soundtrack } from "./Soundtrack";
import { Tells } from "./Tells";
import { Timeline } from "./Timeline";

const POLL_MS = 3_000;

// Memories, Dates and CGs first; the Album opens on the first.
const ALBUM_TABS = [
  "memories",
  // #2303: the dates won from Wish, and Date Night's earlier evenings.
  "dates",
  // #2458: hangouts with her friends.
  "hangouts",
  "cgs",
  "stickers",
  // Kitty Cards' painted kittens, beside the other cut-out art.
  "kittens",
  "photos",
  "cards",
  "timeline",
  "favorites",
  "soundtrack",
  "tells",
] as const;
export type AlbumTab = (typeof ALBUM_TABS)[number];

const TAB_META: Record<AlbumTab, { labelKey: string; Icon: LucideIcon }> = {
  cgs: { labelKey: "ui.otomeForge.album.tabCgs", Icon: Images },
  stickers: { labelKey: "ui.otomeForge.album.tabStickers", Icon: StickerIcon },
  kittens: { labelKey: "ui.otomeForge.album.tabKittens", Icon: Cat },
  photos: { labelKey: "ui.otomeForge.album.tabPhotos", Icon: Camera },
  cards: { labelKey: "ui.otomeForge.album.tabCards", Icon: MoonStar },
  dates: { labelKey: "ui.otomeForge.album.tabDates", Icon: Wine },
  hangouts: { labelKey: "ui.otomeForge.album.tabHangouts", Icon: PartyPopper },
  memories: { labelKey: "ui.otomeForge.album.tabMemories", Icon: BookHeart },
  timeline: { labelKey: "ui.otomeForge.album.tabTimeline", Icon: CalendarHeart },
  favorites: { labelKey: "ui.otomeForge.album.tabFavorites", Icon: Quote },
  soundtrack: { labelKey: "ui.otomeForge.album.tabSoundtrack", Icon: Music },
  tells: { labelKey: "ui.otomeForge.album.tabTells", Icon: Eye },
};

const READ_KEYS: Record<NonNullable<AlbumMemory["read"]>, string> = {
  unread: "ui.otomeForge.album.unread",
  "in-progress": "ui.otomeForge.album.reading",
  done: "ui.otomeForge.album.read",
};

const MEMORY_FILTERS = ["all", 3, 4, 5] as const;
const RARITY_LABEL_KEYS = {
  3: "ui.otomeForge.wish.rarity3",
  4: "ui.otomeForge.wish.rarity4",
  5: "ui.otomeForge.wish.rarity5",
};

export function useAlbum(runKey: string) {
  const otome = useOtomeApi();
  return useQuery({
    queryKey: albumQueryKey(runKey),
    queryFn: () => otome.get<AlbumView>(`${runPath(runKey)}/album`),
    // The reader changes what the Album lists (read state, story CGs) while it is away, as it does Home's.
    refetchOnMount: "always",
    refetchInterval: (query) =>
      query.state.data?.memories.some((memory) => memory.art?.state === "pending") ||
      query.state.data?.stickers?.some((sticker) => sticker.art?.state === "pending") ||
      query.state.data?.kittens?.some((kitten) => kitten.art?.state === "pending") ||
      query.state.data?.cards?.some((card) => card.art.state === "pending")
        ? POLL_MS
        : false,
  });
}

interface AlbumProps {
  runKey: string;
  view: RunView;
  /** Opens a Memory's Character Story or a Moment in the reader. */
  onOpenStory: (key: string) => void;
  /** #2303: opens a won date to plan, or an earlier evening, in the date screen. */
  onOpenDate: (open: DateOpen) => void;
  /** The tab it opens on (#2303: the one left for a date); the first, Memories, by default. */
  initialTab?: AlbumTab;
  onTabChange?: (tab: AlbumTab) => void;
  /** #2458: a friend's invitation to hang out, accepted in Messages: Hangouts opens its plan with them chosen. */
  hangoutInvite?: HangoutInvite | null;
  onHangoutInviteDone?: () => void;
}

/** Follow a plan started here or already pending when the player opens a story. */
export function AlbumPlanWatcher({ view }: { view: RunView }) {
  useDates(view.runKey, view);
  useHangouts(view.runKey, view);
  return null;
}

export function Album({
  runKey,
  view,
  onOpenStory,
  onOpenDate,
  initialTab = ALBUM_TABS[0],
  onTabChange,
  hangoutInvite,
  onHangoutInviteDone,
}: AlbumProps) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const id = useId();
  const queryClient = useQueryClient();
  const album = useAlbum(runKey);
  // #2276: keepsakes are Album pictures too: each finished date's painted keepsake, next to the Photo Shoot's photos.
  const dates = useDates(runKey);
  const actions = useItemActions(runKey);
  const markSeen = useMarkSeen(runKey);
  const [tab, setTab] = useState<AlbumTab>(initialTab);
  const [viewing, setViewing] = useState<number | null>(null);
  const [viewingSticker, setViewingSticker] = useState<number | null>(null);
  // A photo is held by its key: the list can change under the viewer (a photo taken elsewhere lands first), and Delete
  // must take the one shown.
  const [viewingPhoto, setViewingPhoto] = useState<string | null>(null);
  // A card too: one painted meanwhile takes its place in Arcana order, so the indexes move.
  const [viewingCard, setViewingCard] = useState<string | null>(null);
  // A kitten too: one cut out meanwhile takes its place in cast order.
  const [viewingKitten, setViewingKitten] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  // A deleted photo's tile goes with it: once the viewer has closed (and handed focus back), focus moves to the panel.
  const focusPanel = useRef(false);
  useEffect(() => {
    if (viewingPhoto !== null || !focusPanel.current) return;
    focusPanel.current = false;
    panelRef.current?.focus({ preventScroll: true });
  }, [viewingPhoto]);
  const stickers = useStickerImages(view, album.data?.stickers ?? []);
  // Stubs and servers older than #2151's Album send no cards.
  const cards = useCardImages(view, album.data?.cards ?? []);
  // Nor kittens.
  const kittens = useKittenImages(view, album.data?.kittens ?? []);
  const [memory, setMemory] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  // The soundtrack's chosen row plays while the Album is open; none lets the story's own music go on. A chapter's theme
  // is held as the reader holds it, with its saved track, so it is never made again (Home's mood stands in only while
  // its file is gone and nothing else plays).
  const song = album.data?.soundtrack.find((entry) => entry.cue === playing);
  useMusicCue(
    !song
      ? undefined
      : "chapter" in song
        ? { chapterKey: song.chapter.key, mood: "home", track: song.track }
        : song.cue,
  );

  const head = (
    <div className="of-page-head of-page-head--tight">
      <h1 className="of-title" tabIndex={-1}>
        {t("ui.otomeForge.common.screenAlbum")}
      </h1>
      <p className="of-hand">{t("ui.otomeForge.album.note")}</p>
    </div>
  );

  if (!album.data) {
    return (
      <div className="of-page of-album">
        {head}
        {album.isError ? (
          <div className="of-panel of-panel--center of-card of-glass" role="alert">
            <p className="of-error">{otome.errorMessage(album.error)}</p>
            <button type="button" className="of-button of-button--quiet of-glass" onClick={() => void album.refetch()}>
              <RotateCcw size={16} strokeWidth={2} aria-hidden="true" />
              {t("ui.otomeForge.common.retry")}
            </button>
          </div>
        ) : (
          <div className="of-center" role="status">
            <Heart className="of-pulse" size={26} strokeWidth={1.6} fill="currentColor" aria-hidden="true" />
            <p className="of-body">{t("ui.otomeForge.album.loading")}</p>
          </div>
        )}
      </div>
    );
  }

  const data = album.data;
  // Stubs and servers older than #2087 send no photos.
  const keepsakes = albumKeepsakes(dates.data?.dates ?? []);
  const photos = [...keepsakes, ...(data.photos ?? [])];
  const photoIndex = viewingPhoto === null ? -1 : photos.findIndex((image) => image.key === viewingPhoto);
  const rereadDate = photos[photoIndex]?.source === "keepsake" ? photos[photoIndex]?.ref : undefined;
  const cardIndex = viewingCard === null ? -1 : cards.images.findIndex((image) => image.key === viewingCard);
  const kittenIndex = viewingKitten === null ? -1 : kittens.images.findIndex((image) => image.key === viewingKitten);
  const shownMemory = data.memories.find((item) => item.id === memory) ?? null;
  /** Opens a Memory's page; a new one is new no more. */
  const show = (itemId: string) => {
    setMemory(itemId);
    if (data.memories.some((item) => item.id === itemId && item.new)) markSeen(itemId);
  };
  /** Deletes the photo shown, closes the viewer and leaves focus on the Photos panel (its tile is gone). */
  const deletePhoto = async (image: AlbumImage) => {
    await otome.post(`${runPath(runKey)}/photos/${encodeURIComponent(image.key.replace(/^photo:/u, ""))}/delete`, {});
    focusPanel.current = true;
    setViewingPhoto(null);
    // Home tapes the newest photo into the note: it reads again too.
    await invalidateCollection(queryClient, runKey);
  };
  const panel =
    tab === "cgs" ? (
      <CgGrid
        view={view}
        images={data.cgs}
        emptyKey="ui.otomeForge.album.cgsEmpty"
        noImagesKey="ui.otomeForge.album.cgsNoImages"
        onView={setViewing}
      />
    ) : tab === "stickers" ? (
      <StickerGrid runKey={runKey} view={view} stickers={stickers} actions={actions} onView={setViewingSticker} />
    ) : tab === "kittens" ? (
      <KittenGrid runKey={runKey} view={view} kittens={kittens} actions={actions} onView={setViewingKitten} />
    ) : tab === "photos" ? (
      <>
        {keepsakes.length ? <p className="of-hint">{t("ui.otomeForge.album.keepsakesHint")}</p> : null}
        <CgGrid
          view={view}
          images={photos}
          emptyKey="ui.otomeForge.album.photosEmpty"
          noImagesKey="ui.otomeForge.album.photosNoImages"
          square
          onView={(index) => setViewingPhoto(photos[index]?.key ?? null)}
        />
      </>
    ) : tab === "dates" ? (
      <Dates runKey={runKey} view={view} actions={actions} onOpenDate={onOpenDate} />
    ) : tab === "hangouts" ? (
      <Hangouts
        runKey={runKey}
        view={view}
        onOpenStory={onOpenStory}
        invite={hangoutInvite ?? null}
        {...(onHangoutInviteDone ? { onInviteDone: onHangoutInviteDone } : {})}
      />
    ) : tab === "cards" ? (
      <CardGrid runKey={runKey} view={view} cards={cards} actions={actions} onView={setViewingCard} />
    ) : tab === "memories" ? (
      <Memories view={view} memories={data.memories} onShow={show} />
    ) : tab === "timeline" ? (
      <Timeline view={view} entries={data.timeline} memories={data.memories} onShow={show} />
    ) : tab === "favorites" ? (
      <Favorites view={view} favorites={data.favorites} />
    ) : tab === "soundtrack" ? (
      <Soundtrack
        runKey={runKey}
        entries={data.soundtrack}
        homeCue={normalizeOtomeAudio(view.world.audio).homeCue}
        playing={playing}
        onPlay={setPlaying}
        lis={view.lis}
      />
    ) : (
      <Tells view={view} tells={data.tells} />
    );

  return (
    <div className="of-page of-album">
      {head}
      <TabList
        id={id}
        tabs={ALBUM_TABS}
        tab={tab}
        onChange={(next) => {
          setTab(next);
          onTabChange?.(next);
        }}
        label={t("ui.otomeForge.album.tabsLabel")}
        labelOf={(name) => t(TAB_META[name].labelKey)}
        iconOf={(name) => TAB_META[name].Icon}
        // A new Memory, Moment or Snapshot, and (#2303) a new date.
        fresh={
          new Set<AlbumTab>([
            ...(data.memories.some((item) => item.new) ? (["memories"] as const) : []),
            ...(dates.data?.pulled.some((entry) => entry.new) ? (["dates"] as const) : []),
          ])
        }
        freshLabel={t("ui.otomeForge.common.hasNew")}
        className="of-album-tabs"
      />
      <div
        ref={panelRef}
        key={tab}
        id={`${id}-${tab}-panel`}
        className="of-tab-panel"
        role="tabpanel"
        aria-labelledby={`${id}-${tab}-tab`}
        tabIndex={0}
      >
        {panel}
      </div>
      {viewing !== null && data.cgs[viewing] ? (
        <CgViewer view={view} images={data.cgs} index={viewing} onIndex={setViewing} onClose={() => setViewing(null)} />
      ) : null}
      {viewingSticker !== null && stickers.images[viewingSticker] ? (
        <CgViewer
          view={view}
          images={stickers.images}
          index={viewingSticker}
          onIndex={setViewingSticker}
          onClose={() => setViewingSticker(null)}
        />
      ) : null}
      {photoIndex >= 0 ? (
        <CgViewer
          view={view}
          images={photos}
          index={photoIndex}
          onIndex={(index) => setViewingPhoto(photos[index]?.key ?? null)}
          onClose={() => setViewingPhoto(null)}
          onDelete={photos[photoIndex]?.source === "photo" ? deletePhoto : undefined}
          onReread={rereadDate ? () => onOpenStory(rereadDate) : undefined}
        />
      ) : null}
      {cardIndex >= 0 ? (
        <CgViewer
          view={view}
          images={cards.images}
          index={cardIndex}
          onIndex={(index) => setViewingCard(cards.images[index]?.key ?? null)}
          onClose={() => setViewingCard(null)}
        />
      ) : null}
      {kittenIndex >= 0 ? (
        <CgViewer
          view={view}
          images={kittens.images}
          index={kittenIndex}
          onIndex={(index) => setViewingKitten(kittens.images[index]?.key ?? null)}
          onClose={() => setViewingKitten(null)}
        />
      ) : null}
      {/* The prompt review takes the place of the Memory's page while it shows (one dialog over the stage at a time). */}
      {shownMemory && !actions.review ? (
        <Dialog
          wide
          title={t("ui.otomeForge.album.memoryTitle")}
          onClose={() => setMemory(null)}
          actions={
            <button type="button" className="of-button of-button--quiet of-glass" onClick={() => setMemory(null)}>
              {t("ui.otomeForge.wardrobe.close")}
            </button>
          }
        >
          <ItemDetail view={view} item={shownMemory} actions={actions} onOpenStory={onOpenStory} />
        </Dialog>
      ) : null}
      <PaintReviewDialog actions={actions} />
    </div>
  );
}

interface CgGridProps {
  view: RunView;
  images: readonly AlbumImage[];
  /** What the empty grid says, with images on and without. */
  emptyKey: string;
  noImagesKey: string;
  /** Square tiles (Photo Shoot photos). */
  square?: boolean;
  onView: (index: number) => void;
}

/** The CGs, or the Photos: a tile per image, newest first, each opening the viewer. */
function CgGrid({ view, images, emptyKey, noImagesKey, square = false, onView }: CgGridProps) {
  const { t } = useTranslation();
  const formatAt = useFormatAt();
  if (!images.length) {
    const Icon = square ? Camera : Images;
    return (
      <p className="of-empty of-glass">
        <Icon size={20} strokeWidth={1.8} aria-hidden="true" />
        {imagesOn(view) ? t(emptyKey) : t(noImagesKey)}
      </p>
    );
  }
  return (
    <ul className={square ? "of-album-cgs of-album-cgs--photo" : "of-album-cgs"}>
      {images.map((image, index) => {
        const li = view.lis.find((item) => item.id === image.li) ?? null;
        const title =
          image.title || (li ? t("ui.otomeForge.album.cgWith", { name: li.name }) : t("ui.otomeForge.album.cg"));
        return (
          <li key={image.key}>
            <button
              type="button"
              className="of-album-cg"
              aria-label={t(image.film ? "ui.otomeForge.album.watchFilm" : "ui.otomeForge.album.viewCg", { title })}
              onClick={() => onView(index)}
            >
              <img src={image.url} alt="" loading="lazy" decoding="async" />
              {image.film ? (
                <span className="of-album-cg-film" aria-hidden="true">
                  <Play size={16} strokeWidth={2} fill="currentColor" />
                </span>
              ) : null}
              <span className="of-album-cg-caption" aria-hidden="true">
                <span className="of-album-cg-title">{title}</span>
                <span className="of-album-cg-date">{formatAt(image.at)}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** The Album's stickers with their titles ("Ines · Laughing"), and the painted ones as viewer images. */
function useStickerImages(view: RunView, stickers: readonly AlbumSticker[]) {
  const { t } = useTranslation();
  const labels = useStickers(view);
  const tiles = stickers.map((sticker) => {
    const mine = sticker.owner === PLAYER_STICKER_OWNER;
    const cast = [...view.lis, ...(view.friends ?? [])];
    const who = mine ? view.player.name : (cast.find((li) => li.id === sticker.owner)?.name ?? "");
    const label = sticker.label || labels.byId.get(sticker.id)?.label || sticker.emotion;
    const title = who ? t("ui.otomeForge.album.stickerTitle", { name: who, sticker: label }) : label;
    return { sticker, title, Icon: labels.byId.get(sticker.id)?.Icon ?? StickerIcon };
  });
  const images: AlbumImage[] = tiles.flatMap(({ sticker, title }) =>
    sticker.url
      ? [
          {
            key: `sticker:${sticker.id}`,
            url: sticker.url,
            at: "",
            source: "sticker" as const,
            title,
            name: sticker.name,
            ...(sticker.owner === PLAYER_STICKER_OWNER ? {} : { li: sticker.owner }),
          },
        ]
      : [],
  );
  return { tiles, images };
}

/**
 * The protagonist's stickers, then each love interest's, then (#2477) each friend's: painted ones open the viewer and
 * offer Repaint (#2299), waiting ones offer Paint.
 */
function StickerGrid({
  runKey,
  view,
  stickers,
  actions,
  onView,
}: {
  runKey: string;
  view: RunView;
  stickers: ReturnType<typeof useStickerImages>;
  actions: ItemActions;
  onView: (index: number) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const owners = [
    { owner: PLAYER_STICKER_OWNER, title: t("ui.otomeForge.album.stickersYours") },
    ...view.lis.map((li) => ({ owner: li.id, title: li.name })),
    ...(view.friends ?? []).map((friend) => ({
      owner: friend.id,
      title: t("ui.otomeForge.album.stickersFriend", { name: friend.name }),
    })),
  ];
  const images = new Map(stickers.images.map((image, index) => [image.key, index]));
  return (
    <div className="of-album-stickers">
      <p className="of-hint">
        {imagesOn(view) ? t("ui.otomeForge.album.stickersHint") : t("ui.otomeForge.album.stickersNoImages")}
      </p>
      {owners.map(({ owner, title }) => {
        const tiles = stickers.tiles.filter((tile) => tile.sticker.owner === owner);
        if (!tiles.length) return null;
        return (
          <section key={owner} aria-labelledby={`${id}-${owner}`}>
            <h2 id={`${id}-${owner}`} className="of-album-stickers-title">
              {title}
            </h2>
            <ul className="of-album-cgs of-album-cgs--sticker">
              {tiles.map(({ sticker, title: tileTitle, Icon }) => {
                const index = images.get(`sticker:${sticker.id}`);
                const target = {
                  id: `sticker:${sticker.id}`,
                  subject: tileTitle,
                  paintPath: `${runPath(runKey)}/art/sticker`,
                  promptPath: `${runPath(runKey)}/art/sticker/prompt`,
                  body: { sticker: sticker.id },
                };
                const busy = actions.busy.has(target.id);
                const error = actions.errors[target.id];
                const titleId = `${id}-${sticker.id}`;
                // #2299: a painted sticker (the Album sends no paint for one) can be painted again; it stays shown
                // while the new one paints and is cut out (pending), and after a failure, which offers Try again. Its
                // Repaint stays in place, disabled, while it paints, so a refetch never takes away the focused button.
                const painting = busy || sticker.art?.state === "pending";
                const repaint = imagesOn(view) && (!sticker.art || sticker.art.state === "pending");
                return (
                  <li key={sticker.id}>
                    {index !== undefined ? (
                      <>
                        <button
                          type="button"
                          className="of-album-cg of-album-sticker"
                          aria-label={t("ui.otomeForge.album.viewCg", { title: tileTitle })}
                          onClick={() => onView(index)}
                        >
                          <img src={sticker.url} alt="" loading="lazy" decoding="async" />
                          <span className="of-album-cg-caption" aria-hidden="true">
                            <span id={titleId} className="of-album-cg-title">
                              {tileTitle}
                            </span>
                          </span>
                        </button>
                        {painting ? (
                          <span className="of-hint" role="status">
                            {t("ui.otomeForge.wish.painting")}
                          </span>
                        ) : null}
                        {repaint || (imagesOn(view) && paintWaits(sticker.art)) ? (
                          <>
                            <button
                              type="button"
                              className="of-button of-button--quiet of-button--small of-glass"
                              aria-describedby={titleId}
                              aria-label={
                                repaint ? t("ui.otomeForge.album.repaintSticker", { title: tileTitle }) : undefined
                              }
                              aria-disabled={painting}
                              onClick={() => {
                                if (!painting) void actions.paint(target);
                              }}
                            >
                              {repaint ? (
                                <Paintbrush size={14} strokeWidth={2} aria-hidden="true" />
                              ) : (
                                <RotateCcw size={14} strokeWidth={2} aria-hidden="true" />
                              )}
                              {repaint
                                ? t("ui.otomeForge.album.repaintStickerShort")
                                : t("ui.otomeForge.wish.paintRetry")}
                            </button>
                            <CostHint images={1} />
                          </>
                        ) : null}
                        {error ? (
                          <span className="of-error" role="alert">
                            {error}
                          </span>
                        ) : null}
                      </>
                    ) : (
                      <div className="of-album-cg of-album-sticker of-album-sticker--quiet">
                        <Icon size={28} strokeWidth={1.7} aria-hidden="true" />
                        <span id={titleId} className="of-album-cg-title">
                          {tileTitle}
                        </span>
                        {sticker.art?.state === "pending" ? (
                          <span className="of-hint" role="status">
                            {t("ui.otomeForge.wish.painting")}
                          </span>
                        ) : paintWaits(sticker.art) ? (
                          <>
                            <button
                              type="button"
                              className="of-button of-button--quiet of-button--small of-glass"
                              aria-describedby={titleId}
                              aria-disabled={busy}
                              onClick={() => {
                                if (!busy) void actions.paint(target);
                              }}
                            >
                              {sticker.art?.state === "waiting-consent" ? (
                                <Paintbrush size={14} strokeWidth={2} aria-hidden="true" />
                              ) : (
                                <RotateCcw size={14} strokeWidth={2} aria-hidden="true" />
                              )}
                              {sticker.art?.state === "waiting-consent"
                                ? t("ui.otomeForge.wish.paint")
                                : t("ui.otomeForge.wish.paintRetry")}
                            </button>
                            <CostHint images={1} />
                          </>
                        ) : null}
                        {error ? (
                          <span className="of-error" role="alert">
                            {error}
                          </span>
                        ) : null}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/** The Album's kittens titled "Ines as a kitten" (Kitty Cards' own words), each a viewer image (`kitten:<owner>`). */
function useKittenImages(view: RunView, kittens: readonly KittenView[]) {
  const { t } = useTranslation();
  const tiles = kittens.flatMap((kitten) => {
    const who =
      kitten.owner === "player" ? view.player.name : (view.lis.find((li) => li.id === kitten.owner)?.name ?? "");
    return kitten.url ? [{ kitten, url: kitten.url, title: t("ui.otomeForge.kitty.asKitten", { name: who }) }] : [];
  });
  const images = tiles.map(({ kitten, url, title }): AlbumImage => ({
    key: `kitten:${kitten.owner}`,
    url,
    at: "",
    source: "kitten",
    title,
    ...(kitten.owner === "player" ? {} : { li: kitten.owner }),
  }));
  return { tiles, images };
}

/**
 * Kitty Cards' kittens, hers then the cast's, cut out as stickers are: each opens the viewer to save it and
 * offers Repaint (1 image, through the prompt review when it is on). It stays shown while the new one paints and is cut
 * out, and after a failure, with its Repaint in place, disabled while it paints, so a refetch never takes the focus.
 * One waiting for its first paint is painted from Kitty Cards' Paint our kittens, not here.
 */
function KittenGrid({
  runKey,
  view,
  kittens,
  actions,
  onView,
}: {
  runKey: string;
  view: RunView;
  kittens: ReturnType<typeof useKittenImages>;
  actions: ItemActions;
  onView: (key: string) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  if (!kittens.tiles.length) {
    return (
      <p className="of-empty of-glass">
        <Cat size={20} strokeWidth={1.8} aria-hidden="true" />
        {imagesOn(view) ? t("ui.otomeForge.album.kittensEmpty") : t("ui.otomeForge.album.kittensNoImages")}
      </p>
    );
  }
  return (
    <ul className="of-album-cgs of-album-cgs--sticker">
      {kittens.tiles.map(({ kitten, url, title }) => {
        const target = {
          id: `kitten:${kitten.owner}`,
          subject: title,
          paintPath: `${runPath(runKey)}/art/kitten`,
          promptPath: `${runPath(runKey)}/art/kitten/prompt`,
          body: { owner: kitten.owner, repaint: true },
        };
        const painting = actions.busy.has(target.id) || kitten.art?.state === "pending";
        const error = actions.errors[target.id];
        const titleId = `${id}-${kitten.owner}`;
        return (
          <li key={kitten.owner}>
            <button
              type="button"
              className="of-album-cg of-album-sticker"
              aria-label={t("ui.otomeForge.album.viewCg", { title })}
              onClick={() => onView(`kitten:${kitten.owner}`)}
            >
              <img src={url} alt="" loading="lazy" decoding="async" />
              <span className="of-album-cg-caption" aria-hidden="true">
                <span id={titleId} className="of-album-cg-title">
                  {title}
                </span>
              </span>
            </button>
            {painting ? (
              <span className="of-hint" role="status">
                {t("ui.otomeForge.wish.painting")}
              </span>
            ) : null}
            {imagesOn(view) ? (
              <>
                <button
                  type="button"
                  className="of-button of-button--quiet of-button--small of-glass"
                  aria-describedby={titleId}
                  aria-label={t("ui.otomeForge.album.repaintKitten", { title })}
                  aria-disabled={painting}
                  onClick={() => {
                    if (!painting) void actions.paint(target);
                  }}
                >
                  <Paintbrush size={14} strokeWidth={2} aria-hidden="true" />
                  {t("ui.otomeForge.album.repaintKittenShort")}
                </button>
                <CostHint images={1} />
              </>
            ) : null}
            {error ? (
              <span className="of-error" role="alert">
                {error}
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function Memories({
  view,
  memories,
  onShow,
}: {
  view: RunView;
  memories: AlbumMemory[];
  onShow: (id: string) => void;
}) {
  const { t } = useTranslation();
  const kindLabel = useKindLabel();
  const group = useId();
  const [rarity, setRarity] = useState<MemoryRarityFilter>("all");
  const shown = albumMemories(memories, rarity);
  return (
    <>
      <fieldset className="of-segmented of-memory-filters of-glass">
        <legend className="of-visually-hidden">{t("ui.otomeForge.album.rarityFilterLabel")}</legend>
        {MEMORY_FILTERS.map((value) => (
          <label key={value} className="of-segment" data-checked={rarity === value}>
            <input
              type="radio"
              className="of-visually-hidden"
              name={group}
              value={value}
              checked={rarity === value}
              aria-label={value === "all" ? t("ui.otomeForge.album.rarityAll") : t(RARITY_LABEL_KEYS[value])}
              onChange={() => setRarity(value)}
            />
            <span aria-hidden="true">
              {value === "all"
                ? t("ui.otomeForge.album.rarityAll")
                : t("ui.otomeForge.album.rarityOption", { rarity: value })}
            </span>
          </label>
        ))}
      </fieldset>
      <p className="of-hint">{t("ui.otomeForge.album.unplayedFirst")}</p>
      {!shown.length ? (
        <p className="of-empty of-glass">
          <BookHeart size={20} strokeWidth={1.8} aria-hidden="true" />
          {t(memories.length ? "ui.otomeForge.album.rarityEmpty" : "ui.otomeForge.album.memoriesEmpty")}
        </p>
      ) : (
        <ul className="of-keepsakes">
          {shown.map((item) => {
            const li = itemPerson(item, view);
            const state = item.read
              ? t(READ_KEYS[item.read])
              : isUnplayedMemory(item)
                ? t("ui.otomeForge.album.unopened")
                : null;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  className="of-keepsake of-glass"
                  data-rarity={RARITY_NAMES[item.rarity]}
                  style={li ? ({ "--of-li-accent": accentOf(li) } as CSSProperties) : undefined}
                  onClick={() => onShow(item.id)}
                >
                  <ItemArt item={item} view={view} />
                  <span className="of-keepsake-text">
                    <span className="of-keepsake-kind">
                      <RarityStars rarity={item.rarity} />
                      {kindLabel(item, view)}
                      {item.new ? (
                        <span className="of-tab-dot of-new-dot of-item-dot">
                          <span className="of-visually-hidden">{t("ui.otomeForge.common.newItem")}</span>
                        </span>
                      ) : null}
                    </span>
                    <span className="of-keepsake-title">{item.title}</span>
                    {li ? <span className="of-keepsake-who">{li.name}</span> : null}
                    {item.kind === "snapshot3" && item.text ? (
                      <span className="of-keepsake-snapshot">{item.text}</span>
                    ) : null}
                  </span>
                  {state ? (
                    <span className="of-keepsake-state">
                      {item.read === "done" ? null : <BookOpen size={12} strokeWidth={2} aria-hidden="true" />}
                      {state}
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
