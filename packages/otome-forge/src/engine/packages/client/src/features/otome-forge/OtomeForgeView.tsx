// ──────────────────────────────────────────────
// Otome Forge: the Home tab. Reads the host props, applies the look, and routes between the screens on the stage.
// ──────────────────────────────────────────────
// The active story's audio (M2b, hooks/use-otome-audio.ts) is held here for every screen, so its player and its music
// carry on from Home to the Story screen, the reader and back: the reader's own provider then adds nothing. Its music
// claims each scene's cue; the screens of a story play the home cue, and the others are silent.
// M4: Wish, the Wardrobe and the Album open an item's Character Story, Moment or first-wear beat in the reader, and the
// reader's Back returns to the screen that opened it.
// #2542: Home's door opens the Hearth (screens/hearth/Hearth.tsx), whose Back leads Home; a home scene opens in the
// reader from it, and the reader's Back returns to it.
// A failed summary shows on every screen of the open story (components/MemoryBanner.tsx), never on the story list:
// the index carries no memory status, and a request for each story is not worth it, so a story's banner shows once
// it is opened.
// #2592: on a story's Home, the top bar's question mark opens Home's guide (components/HomeGuide.tsx), held open here
// and closed whenever the screen or the story changes beneath it.
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { Heart, RotateCcw } from "lucide-react";
import { useOtomeApi } from "./api";
import { Dock } from "./components/Dock";
import { HomeGuide } from "./components/HomeGuide";
import { MemoryBanner } from "./components/MemoryBanner";
import { Stage } from "./components/Stage";
import { TopBar } from "./components/TopBar";
import { useConnections } from "./hooks/use-engine-resources";
import { INDEX_QUERY_KEY, useOtomeIndex } from "./hooks/use-index";
import { useLook, type LookPreference } from "./hooks/use-look";
import { OtomeAudioProvider } from "./hooks/use-otome-audio";
import { OtomeHapticsProvider } from "./hooks/use-otome-haptics";
import { HapticsStop } from "./components/HapticsStop";
import { fetchRunView, runQueryKey, useRun, useSampledAccents } from "./hooks/use-run";
import { accentOf } from "./lib/accent";
import { dropStaleCareNotes } from "./lib/cycle-storage";
import { localDay } from "./lib/tap-mood";
import { OtomePropsContext, readOtomeProps } from "./props";
import { BibleView, FriendBibleView, PlayerBibleView } from "./screens/BibleView";
import { ClawMachine } from "./screens/dates/ClawMachine";
import { DateNight, type DateOpen } from "./screens/dates/DateNight";
import type { HangoutInvite } from "./screens/album/Hangouts";
import { DatesHub, type DateActivity } from "./screens/dates/DatesHub";
import { KittyCards } from "./screens/dates/KittyCards";
import { Pinball } from "./screens/dates/Pinball";
import { PhotoShoot } from "./screens/dates/PhotoShoot";
import { ReadHim } from "./screens/dates/ReadHim";
import { ReadMe } from "./screens/dates/ReadMe";
import { TarotNight } from "./screens/dates/TarotNight";
import { ForgeProgress, PLAYER_BIBLE } from "./screens/ForgeProgress";
import { Hearth } from "./screens/hearth/Hearth";
import { HomeScreen, useHomeLi } from "./screens/home/HomeScreen";
import { ClosesLanding } from "./screens/phone/CloseAndRemember";
import { PhoneScreen, useDailyMessages, type PhoneOpen } from "./screens/phone/PhoneScreen";
import { StickerNotice } from "./screens/phone/StickerPicker";
import { Placeholder } from "./screens/Placeholder";
import { Album, type AlbumTab } from "./screens/album/Album";
import { Reader } from "./screens/reader/Reader";
import { RemindMe } from "./screens/remind/RemindMe";
import {
  DOCK_SCREENS,
  RUN_SCREENS,
  SCREEN_NAME_KEYS,
  playsHomeCue,
  type DockScreen,
  type ScreenId,
} from "./screens/screens";
import { Settings, type SettingsAsk, type SettingsTab } from "./screens/settings/Settings";
import { SetupWizard } from "./screens/setup/SetupWizard";
import { StoryHome } from "./screens/story/StoryHome";
import { Wardrobe } from "./screens/wardrobe/Wardrobe";
import { WishScreen } from "./screens/wish/WishScreen";
import { WorldPicker } from "./screens/WorldPicker";
import type { OtomeIndex, RunView } from "./shared/api-types";
import type { WardrobeOwner } from "./shared/wardrobe";

const DOCKED: ReadonlySet<ScreenId> = new Set<ScreenId>(["home", ...DOCK_SCREENS]);
/** No input in Otome Hearth for this long, and its ambient loops hold still (theme/styles.ts). */
const REST_AFTER_MS = 30_000;
/** `input` and `focusin` count too: dictation, a predictive-text pick or a screen reader moves no pointer or key. */
const WAKE_EVENTS = [
  "pointerdown",
  "pointermove",
  "keydown",
  "wheel",
  "touchstart",
  "scroll",
  "input",
  "focusin",
] as const;

/**
 * Marks the root `data-resting` once nothing has been touched for REST_AFTER_MS, and clears it on the next input, so
 * a phone left on a screen stops drawing its drifting glows, motes and his breathing (each frame also redrew the
 * frosted glass over them). Listens on the root itself: Otome Hearth renders in a shadow root, which a scroll does
 * not leave. Sets the attribute directly, so resting re-renders nothing.
 */
function useRest() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    let last = Date.now();
    let timer = 0;
    const check = () => {
      const left = last + REST_AFTER_MS - Date.now();
      if (left > 0) {
        timer = window.setTimeout(check, left);
        return;
      }
      timer = 0;
      root.dataset.resting = "true";
    };
    const wake = () => {
      last = Date.now();
      if (root.dataset.resting) delete root.dataset.resting;
      if (!timer) timer = window.setTimeout(check, REST_AFTER_MS);
    };
    for (const type of WAKE_EVENTS) root.addEventListener(type, wake, { capture: true, passive: true });
    timer = window.setTimeout(check, REST_AFTER_MS);
    return () => {
      window.clearTimeout(timer);
      for (const type of WAKE_EVENTS) root.removeEventListener(type, wake, { capture: true });
      delete root.dataset.resting;
    };
  }, []);
  return ref;
}
/** The Dates activities this build opens (M5), each a screen taking ActivityScreenProps. */
const ACTIVITIES: ReadonlySet<DateActivity> = new Set<DateActivity>([
  "read-him",
  "read-me",
  "tarot",
  "photo-shoot",
  "claw",
  "kitty",
  "pinball",
]);

/**
 * 0.51.0: whether the story keeps `screen` locked for now (RunView `locked`): Wish, or Games and the games in it. A
 * date is none of them: it opens from Messages, Wish, the Album or Story.
 */
const lockedScreen = (screen: ScreenId, locked: RunView["locked"]) =>
  screen === "wish"
    ? !!locked?.wish
    : !!locked?.games && (screen === "dates" || ACTIVITIES.has(screen as DateActivity));

interface ScreensProps {
  lookPreference: LookPreference;
  onLookPreference: (preference: LookPreference) => void;
}

function OtomeForgeScreens({ lookPreference, onLookPreference }: ScreensProps) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const queryClient = useQueryClient();
  const index = useOtomeIndex();
  const activeRun = index.data?.activeRun ?? null;
  const run = useRun(activeRun);
  const [chosen, setChosen] = useState<ScreenId | null>(null);
  const [settingsReturn, setSettingsReturn] = useState<ScreenId>("picker");
  // Each way into Settings, a new object: one made while Settings shows (the memory banner's) switches its tab.
  const [settingsAsk, setSettingsAsk] = useState<SettingsAsk>({ tab: "look" });
  const [bibleLi, setBibleLi] = useState<string | null>(null);
  const [chapterKey, setChapterKey] = useState<string | null>(null);
  // Where the reader's Back leads: the Story screen, or the Wish, Wardrobe or Album screen that opened an item's story.
  const [readerReturn, setReaderReturn] = useState<ScreenId>("story");
  // The thread the phone shows (Home's Reply opens one with the note it quotes; the phone keeps it as the player moves
  // between threads and spends the quote), or null for the thread list.
  const [phoneOpen, setPhoneOpen] = useState<PhoneOpen | null>(null);
  // Who Dates is about: the love interest picked there, kept while a game opens and closes.
  const [datesLi, setDatesLi] = useState<string | null>(null);
  // Whose looks the Wardrobe shows, kept while the reader plays a look's first-wear scene (Back returns to them).
  const [wardrobeOwner, setWardrobeOwner] = useState<WardrobeOwner>();
  // A date reads its scenes full-stage, as the reader does: the top bar steps aside while it says so.
  const [immersive, setImmersive] = useState(false);
  // #2303: the date the date screen shows (a won date to plan, or an earlier one by its key), and where Back leads.
  const [dateOpen, setDateOpen] = useState<DateOpen | null>(null);
  const [dateReturn, setDateReturn] = useState<ScreenId>("album");
  // #2302: where the open date is now (a playthrough's scenes or its ending), so coming back from Settings opens it
  // there, not at its first step. Kept apart from dateOpen, which keys the screen and must not remount it mid-date.
  const [dateAt, setDateAt] = useState<DateOpen | null>(null);
  // The Album's tab when it opens again after a date or a story it opened (#2303), else its own first.
  const [albumTab, setAlbumTab] = useState<AlbumTab | undefined>();
  /** #2458: a friend's invitation to hang out, accepted in Messages, waiting in Album → Hangouts. */
  // #2458: a friend's invitation accepted in Messages, kept with its story so another story never opens it.
  const [hangoutInvite, setHangoutInvite] = useState<(HangoutInvite & { runKey: string }) | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  // #2592: Home's guide is open.
  const [guide, setGuide] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);
  // Set by the player's own navigation or retry, so focus moves only then (never on the first mount, which would take
  // it from the Engine). The button they pressed often leaves with the old screen, so focus lands on the new screen's
  // heading (every screen starts with an <h1 tabIndex={-1}>), which also announces it; after a failed retry, on Try again.
  const navigated = useRef(false);
  const view: RunView | null = run.data ?? null;
  // The top bar's Home button takes the colour of whoever Home is about (the player's pick, else the first LI).
  const homeLi = useHomeLi(activeRun, view);
  // With no choice made, the active story opens where it is: forging, or Home once it is ready.
  const wanted: ScreenId =
    chosen ?? (!activeRun || run.isError ? "picker" : view?.forge.phase === "ready" ? "home" : "forge");
  // 0.51.0: a screen the story keeps locked (one remembered from another story, say) is Home instead.
  const screen: ScreenId = lockedScreen(wanted, view?.locked) ? "home" : wanted;
  const waiting = index.isPending || (chosen === null && !!activeRun && run.isPending);
  // A failed background refetch keeps the screen it already loaded; only a first load that failed shows the error.
  const failed = index.isError && index.data === undefined;
  const shown = waiting ? "loading" : failed ? "error" : screen;
  // Settings → Connections' daily messages, on any screen; the thread open on the phone never gets one.
  useDailyMessages(activeRun, view, screen === "phone" ? (phoneOpen?.li ?? null) : null);
  // His colour from his portrait, on any screen: an LI added mid-story (#2251) is picked the moment his card is linked,
  // where the forge screen alone would have left him on the colour his name hashes to.
  useSampledAccents(view ?? undefined);

  // #2592: the guide belongs to the Home it opened on: another screen or another story closes it.
  useEffect(() => setGuide(false), [screen, activeRun]);

  // Kept while the Album opens a date or a story and Back returns to it, and through Settings on the way (#2302);
  // anywhere else, the Album opens as usual.
  useEffect(() => {
    if (screen !== "album" && screen !== "date-night" && screen !== "reader" && screen !== "settings")
      setAlbumTab(undefined);
  }, [screen]);
  // Once the active story has loaded, its opening screen stays put: a world that finishes forging while the player
  // watches keeps showing the forge (its cast and paint offer) until they choose to go Home.
  const phase = view?.forge.phase ?? null;
  useEffect(() => {
    if (chosen === null && activeRun && phase) setChosen(phase === "ready" ? "home" : "forge");
  }, [activeRun, chosen, phase]);

  useEffect(() => {
    if (!navigated.current || shown === "loading") return;
    navigated.current = false;
    const target = shown === "error" ? retryRef.current : screenRef.current?.querySelector<HTMLElement>("h1");
    target?.focus({ preventScroll: true });
  }, [shown, bibleLi]);

  const go = (next: ScreenId) => {
    if (next !== screen) navigated.current = true;
    setChosen(next);
  };

  const loading = (
    <div className="of-center" role="status">
      <Heart className="of-pulse" size={30} strokeWidth={1.6} fill="currentColor" aria-hidden="true" />
      <p className="of-body">{t("ui.otomeForge.common.loading")}</p>
    </div>
  );
  if (waiting) {
    return (
      <>
        <TopBar />
        {loading}
      </>
    );
  }
  if (failed) {
    return (
      <>
        <TopBar />
        <div className="of-center">
          <div className="of-panel of-panel--center of-card of-glass" role="alert">
            <p className="of-error">{otome.errorMessage(index.error, "ui.otomeForge.common.loadFailed")}</p>
            <div className="of-actions">
              {/* aria-disabled, not disabled: a disabled button would drop the focus the player just gave it. */}
              <button
                ref={retryRef}
                type="button"
                className="of-button of-button--quiet of-glass"
                aria-disabled={index.isFetching}
                onClick={() => {
                  if (index.isFetching) return;
                  navigated.current = true;
                  void index.refetch();
                }}
              >
                <RotateCcw size={16} strokeWidth={2} aria-hidden="true" />
                {t("ui.otomeForge.common.retry")}
              </button>
            </div>
          </div>
        </div>
      </>
    );
  }

  /** Makes a story the active one, then opens it where it is (forging, or Home). */
  const activate = async (runKey: string) => {
    const { index: next } = await otome.post<{ index: OtomeIndex }>(`/runs/${encodeURIComponent(runKey)}/activate`);
    queryClient.setQueryData(INDEX_QUERY_KEY, next);
  };

  const openRun = async (runKey: string) => {
    setOpening(runKey);
    setOpenError(null);
    try {
      await activate(runKey);
      // Loaded again here, so a story whose last load failed opens, or says why it cannot, instead of leaving the
      // picker as it was (the active story's query would not run again by itself).
      await queryClient.fetchQuery({
        queryKey: runQueryKey(runKey),
        queryFn: () => fetchRunView(otome, runKey),
        staleTime: 0,
      });
      navigated.current = true;
      setChosen(null);
    } catch (failure) {
      setOpenError(otome.errorMessage(failure));
    } finally {
      setOpening(null);
    }
  };

  const created = async (made: RunView) => {
    queryClient.setQueryData(runQueryKey(made.runKey), made);
    try {
      await activate(made.runKey);
    } catch (failure) {
      console.warn("Otome Hearth could not open the new story", failure);
      void queryClient.invalidateQueries({ queryKey: INDEX_QUERY_KEY });
    }
    go("forge");
  };

  const openSettings = (tab: SettingsTab = "look", memory = false) => {
    if (screen !== "settings") setSettingsReturn(screen);
    setSettingsAsk(memory ? { tab, memory } : { tab });
    go("settings");
  };
  const selectDockScreen = (next: DockScreen) => go(next === screen ? "home" : next);
  /** Opens a chapter (or an item's story, `story-<itemId>`) in the reader, coming back to `from`. */
  const openReader = (from: ScreenId) => (key: string) => {
    navigated.current = true;
    setChapterKey(key);
    setReaderReturn(from);
    setChosen("reader");
  };
  /** #2303: the date screen, for a won date or an earlier date, from Wish or the Album (0.51.0: or Story). */
  const openDate = (from: ScreenId) => (open: DateOpen) => {
    setDateOpen(open);
    setDateAt(null);
    setDateReturn(from);
    go("date-night");
  };
  // Begin opens the prologue in the reader (its chapter is made at once, its scene written as it opens), then Home;
  // once the prologue is read, Begin goes straight Home. A failure stays on the forge (ForgeProgress shows it).
  const begin = async () => {
    if (!activeRun || view?.prologue) return go("home");
    await otome.post(`/runs/${encodeURIComponent(activeRun)}/prologue`);
    openReader("home")("prologue");
  };
  const bibleOf = view?.lis.find((li) => li.id === bibleLi) ?? null;
  // #2475: Your cast opens a friend's bible too.
  const friendBibleOf = bibleOf ? null : (view?.friends?.find((friend) => friend.id === bibleLi) ?? null);
  const datesOf = view?.lis.find((li) => li.id === (datesLi ?? homeLi?.id)) ?? view?.lis[0] ?? null;

  // Where Back leads. The opening screen and the dock's screens have none.
  const back: Partial<Record<ScreenId, ScreenId>> = {
    settings: settingsReturn,
    setup: "picker",
    forge: view?.forge.phase === "ready" ? "home" : "picker",
    bible: "forge",
    reader: readerReturn,
    phone: "home",
    remind: "home",
    hearth: "home",
    "read-him": "dates",
    "read-me": "dates",
    tarot: "dates",
    "date-night": dateReturn,
    "photo-shoot": "dates",
    claw: "dates",
    kitty: "dates",
    pinball: "dates",
    home: activeRun ? undefined : "picker",
  };
  const backTo = back[screen];
  // #2592: the guide is offered only where Home shows a story's Home (HomeScreen shows nothing without a cast).
  const guideHere = screen === "home" && !!activeRun && !!view && view.lis.length > 0;

  const content =
    screen === "picker" && index.data ? (
      <WorldPicker
        index={index.data}
        opening={opening}
        error={openError}
        onNew={() => go("setup")}
        onOpen={(runKey) => void openRun(runKey)}
      />
    ) : screen === "setup" ? (
      <SetupWizard onCreated={(made) => void created(made)} />
    ) : screen === "forge" && activeRun ? (
      <ForgeProgress
        runKey={activeRun}
        onBegin={begin}
        onOpenBible={(li) => {
          navigated.current = true;
          setBibleLi(li);
          setChosen("bible");
        }}
      />
    ) : screen === "bible" && activeRun && bibleLi === PLAYER_BIBLE && view ? (
      // #2570: the protagonist's own bible, which has no spoiler gate.
      <PlayerBibleView runKey={activeRun} view={view} />
    ) : screen === "bible" && activeRun && bibleOf && view ? (
      <BibleView runKey={activeRun} li={bibleOf} lis={view.lis} />
    ) : screen === "bible" && activeRun && friendBibleOf && view ? (
      <FriendBibleView runKey={activeRun} friend={friendBibleOf} lis={view.lis} friends={view.friends ?? []} />
    ) : screen === "settings" ? (
      <Settings
        run={view}
        lookPreference={lookPreference}
        onLookPreference={onLookPreference}
        ask={settingsAsk}
        // Settings → Stories: the cast needs a story, and neither is offered where Back already leads.
        onOpenCast={activeRun && view && settingsReturn !== "forge" ? () => go("forge") : undefined}
        onOpenStories={settingsReturn === "picker" ? undefined : () => go("picker")}
      />
    ) : screen === "story" && activeRun && view ? (
      <StoryHome
        runKey={activeRun}
        view={view}
        onOpenChapter={openReader("story")}
        onOpenDate={(key) => openDate("story")({ key })}
      />
    ) : screen === "reader" && activeRun && view && chapterKey ? (
      <Reader
        runKey={activeRun}
        chapterKey={chapterKey}
        view={view}
        onExit={() => go(readerReturn)}
        {...(readerReturn === "story"
          ? {}
          : { exitLabel: t("ui.otomeForge.reader.backTo", { screen: t(SCREEN_NAME_KEYS[readerReturn]) }) })}
        onHome={() => go("home")}
      />
    ) : screen === "wish" && activeRun && view ? (
      <WishScreen
        runKey={activeRun}
        view={view}
        onOpenStory={openReader("wish")}
        onOpenWardrobe={(owner) => {
          // #2583: a costume bought in the Shop opens the Wardrobe on the looks of whoever it is for.
          if (owner) setWardrobeOwner(owner);
          go("wardrobe");
        }}
        onOpenDate={(item) => openDate("wish")({ item })}
      />
    ) : screen === "wardrobe" && activeRun && view ? (
      <Wardrobe
        runKey={activeRun}
        view={view}
        onOpenStory={openReader("wardrobe")}
        initialOwner={wardrobeOwner}
        onOwnerChange={setWardrobeOwner}
      />
    ) : screen === "album" && activeRun && view ? (
      <Album
        runKey={activeRun}
        view={view}
        onOpenStory={openReader("album")}
        onOpenDate={openDate("album")}
        initialTab={albumTab}
        onTabChange={setAlbumTab}
        hangoutInvite={hangoutInvite?.runKey === activeRun ? hangoutInvite : null}
        onHangoutInviteDone={() => setHangoutInvite(null)}
      />
    ) : screen === "home" && activeRun && view ? (
      <HomeScreen
        runKey={activeRun}
        view={view}
        onOpenPhone={(open) => {
          setPhoneOpen(open);
          go("phone");
        }}
        onOpenRemind={() => go("remind")}
        onOpenHearth={() => go("hearth")}
      />
    ) : screen === "hearth" && activeRun && view ? (
      <Hearth runKey={activeRun} view={view} onOpenScene={openReader("hearth")} />
    ) : screen === "phone" && activeRun && view ? (
      <PhoneScreen
        runKey={activeRun}
        view={view}
        open={phoneOpen}
        onOpenChange={setPhoneOpen}
        onOpenScene={openReader("phone")}
        onOpenDate={openDate("phone")}
        onOpenHangout={(invite) => {
          setHangoutInvite({ ...invite, runKey: activeRun });
          setAlbumTab("hangouts");
          go("album");
        }}
      />
    ) : screen === "remind" && activeRun && view ? (
      <RemindMe
        runKey={activeRun}
        view={view}
        onOpenTracker={() => openSettings("tracker")}
        onOpenStory={openReader("remind")}
      />
    ) : screen === "dates" && activeRun && view ? (
      <DatesHub
        runKey={activeRun}
        view={view}
        li={datesOf?.id ?? null}
        onPickLi={setDatesLi}
        available={ACTIVITIES}
        onPlay={(activity, li) => {
          setDatesLi(li);
          go(activity);
        }}
      />
    ) : screen === "read-him" && activeRun && view && datesOf ? (
      <ReadHim runKey={activeRun} view={view} li={datesOf} onExit={() => go("dates")} />
    ) : screen === "read-me" && activeRun && view && datesOf ? (
      <ReadMe runKey={activeRun} view={view} li={datesOf} onExit={() => go("dates")} />
    ) : screen === "tarot" && activeRun && view && datesOf ? (
      <TarotNight runKey={activeRun} view={view} li={datesOf} onExit={() => go("dates")} />
    ) : screen === "date-night" && activeRun && view && dateOpen ? (
      <DateNight
        runKey={activeRun}
        view={view}
        open={dateAt ?? dateOpen}
        onExit={() => go(dateReturn)}
        exitLabel={t("ui.otomeForge.reader.backTo", { screen: t(SCREEN_NAME_KEYS[dateReturn]) })}
        onHome={() => go("home")}
        onImmersive={setImmersive}
        onResume={setDateAt}
        onImageSettings={() => openSettings("images")}
      />
    ) : screen === "photo-shoot" && activeRun && view && datesOf ? (
      <PhotoShoot runKey={activeRun} view={view} li={datesOf} onExit={() => go("dates")} />
    ) : screen === "claw" && activeRun && view && datesOf ? (
      <ClawMachine runKey={activeRun} view={view} li={datesOf} onExit={() => go("dates")} />
    ) : screen === "kitty" && activeRun && view && datesOf ? (
      <KittyCards runKey={activeRun} view={view} li={datesOf} onExit={() => go("dates")} />
    ) : screen === "pinball" && activeRun && view && datesOf ? (
      <Pinball runKey={activeRun} view={view} li={datesOf} onExit={() => go("dates")} />
    ) : activeRun && run.isPending ? (
      // A screen of the story whose view is still on its way (the active story changed beneath it).
      loading
    ) : (
      <Placeholder screen={screen} onStories={() => go("picker")} />
    );

  return (
    <OtomeAudioProvider run={view} cue={playsHomeCue(screen, settingsReturn) ? "home" : null}>
      <OtomeHapticsProvider run={view}>
        {/* The reader (and a date's scenes) are full-stage: their own header carries the way out. */}
        {screen === "reader" || (screen === "date-night" && immersive) ? null : (
          <TopBar
            run={
              RUN_SCREENS.has(screen)
                ? {
                    li: homeLi ? { name: homeLi.name, accent: accentOf(homeLi) } : null,
                    starlight: view?.starlight ?? null,
                  }
                : null
            }
            onBack={backTo ? () => go(backTo) : undefined}
            onHome={() => go("home")}
            onSettings={screen === "settings" ? undefined : () => openSettings()}
            onHelp={guideHere ? () => setGuide(true) : undefined}
          />
        )}
        {activeRun && view && screen !== "picker" && screen !== "setup" ? (
          <MemoryBanner
            key={activeRun}
            runKey={activeRun}
            onOpenConnections={(memory) => openSettings("connections", memory)}
            onLeave={() => screenRef.current?.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true })}
          />
        ) : null}
        <div
          key={
            screen === "bible"
              ? `bible-${bibleLi}`
              : screen === "reader"
                ? `reader-${chapterKey}`
                : screen === "read-him" ||
                    screen === "read-me" ||
                    screen === "tarot" ||
                    screen === "photo-shoot" ||
                    screen === "claw" ||
                    screen === "kitty" ||
                    screen === "pinball"
                  ? `${screen}-${activeRun ?? ""}-${datesOf?.id ?? ""}`
                  : screen === "date-night"
                    ? `date-${dateOpen ? JSON.stringify(dateOpen) : ""}`
                    : screen
          }
          ref={screenRef}
          className="of-screen"
        >
          {content}
        </div>
        {/* "You unlocked a new sticker" (#2044), over whichever screen is open. */}
        {view && activeRun ? <StickerNotice view={view} /> : null}
        {/* 0.47.1: a close remembered while the player is away from Messages reads the run view again as it lands. */}
        {activeRun ? (
          <ClosesLanding key={`closes:${activeRun}`} runKey={activeRun} listShown={screen === "phone" && !phoneOpen} />
        ) : null}
        {/* 0.34.0: Stop the toys, over whichever screen is open while they play. */}
        <HapticsStop />
        {DOCKED.has(screen) ? (
          <Dock
            active={screen}
            onSelect={selectDockScreen}
            unseen={view?.unseen}
            ended={!!view?.ended}
            locked={view?.locked}
          />
        ) : null}
        {guide && guideHere ? <HomeGuide name={homeLi?.name ?? ""} onClose={() => setGuide(false)} /> : null}
      </OtomeHapticsProvider>
    </OtomeAudioProvider>
  );
}

/**
 * #2594: keeps the Engine's connection list loaded while Otome Hearth is open, so a provider failure on any screen can
 * name its connection (useOtomeApi reads the names from it and renders its caller again once it arrives).
 */
function ConnectionNames() {
  useConnections();
  return null;
}

export function OtomeForgeView({ capabilityProps }: { capabilityProps: Record<string, unknown> }) {
  const props = readOtomeProps(capabilityProps);
  const { look, preference, setPreference } = useLook();
  // The language the text is actually in (English until a locale ships), not the Engine's: the host tags its element
  // with the Engine locale, and a screen reader would read English with that language's voice. Its direction follows
  // that language too, so English under a right-to-left Engine locale keeps its punctuation where it belongs.
  const { i18n } = useTranslation();
  const language = i18n.resolvedLanguage ?? "en";
  // A caring message from another day goes as Otome Forge opens, whichever screen it opens on (Home also drops one as
  // it sees the day change). ponytail: nothing can run while the page is closed, or at midnight on another screen, so
  // until the next open (or Home) yesterday's note stays in this browser. Upgrade path: a day timer here.
  useEffect(() => dropStaleCareNotes(localDay(props.timeZone, new Date())), [props.timeZone]);
  const restRef = useRest();
  return (
    <div
      ref={restRef}
      className="of-root"
      data-look={look}
      dir={i18n.dir(language)}
      lang={language}
      data-otome-forge-root=""
    >
      <OtomePropsContext.Provider value={props}>
        <ConnectionNames />
        <Stage>
          <OtomeForgeScreens lookPreference={preference} onLookPreference={setPreference} />
        </Stage>
      </OtomePropsContext.Provider>
    </div>
  );
}
