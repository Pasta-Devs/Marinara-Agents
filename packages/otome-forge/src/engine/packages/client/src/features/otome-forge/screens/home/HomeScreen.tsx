// Otome Hearth: Home. The love interest the player chose (or the player, in her own look) stands in a layered scene
// tinted by the time of day, breathing, with a handwritten message of the day, his mood, touch zones (#2152: head,
// cheek, chest, hand, and the crotch under NSFW Heat) that answer at once from lines written in advance, Him / Me, the
// phone, Rough day (which holds the Caring message on a day the period tracker has something to say, #2587) and Remind
// Me. His face: the tap's (a fond touch's face for its zone) while its line shows, else his note's, else cold
// during a rupture, painted once his faces are (cut out when they can be). His lines are voiced as the reader voices
// his story, when Settings → Audio voices him, and the home music plays beneath (OtomeForgeView's audio). Everything
// works without images or audio.
// Each side wears what the Wardrobe's Wear at home put on (a love interest's look cut out, with their faces painted
// on it, as their portrait was), and Me shows what a love interest noticed about her look (P19) beside it.
// #2127: Your thoughts…, beside Remind Me, holds what the protagonist is thinking or planning for the next main chapter
// (ThoughtsSheet), with a dot on the button while they wait.
// #2542: a door beside them opens the Hearth, her own home (screens/hearth/Hearth.tsx), once a love interest stands at
// affection rank 10 (SH/hearth.ts HEARTH_UNLOCK_LEVEL, by the level the run view gives each of them). Until then the
// door is greyed and wears a small lock: it stays focusable, says why in its tooltip and description, shows the same
// words in a status note when it is pressed, and leads nowhere.
// #2587: the rail, top to bottom: Him / Me, Messages, Rough day, Who's home, then one row of round buttons: Remind Me,
// Your thoughts…, Goodnight and the Hearth's door. Goodnight (GoodnightSheet) opens once the love interest on Home
// stands at affection rank 5 (SH/goodnight.ts GOODNIGHT_LEVEL, by the level the run view gives him) and while no
// rupture stands between them; until then it is locked as the door is, each lock with its own words, and the one
// status note says the words of whichever locked button was pressed last. The server refuses both too. In a story
// that has ended (#2459) it is locked as well, in its own words: the server refuses every goodnight there
// (S/routes/ended.ts), the day's written one too.
// #2592: what Home's guide (components/HomeGuide.tsx) walks through carries `data-of-guide`, the figure's cell by who
// stands there (figure-him, figure-me), so the guide says what each side does.
// Routes (S/routes/home.ts): GET /runs/:run/home → HomeView; POST .../home/set {li?, show?} → {home};
// POST .../home/note {li} → {note} (written by the local day's first call, the same note after); GET
// .../lis/:li/lines → LinesView. Both are read again on every visit. The note is asked for once per love interest,
// local day and rupture state from this page (a rupture that opens or is repaired makes the day's note stale, and
// Home's answer then has none; the other state's request is dropped then, so a repair the same day asks again): one
// request in flight, and a failure waits for Try again instead of asking the model again on every visit. L0 shows his
// newest CG or the newest painted place when the server names one. ThoughtsSheet sends POST .../home/thoughts {text}
// → {thoughts}, and Home keeps the answer as its own. GoodnightSheet sends POST .../home/goodnight {li} → {goodnight}.
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Cake,
  CalendarDays,
  DoorClosed,
  DoorOpen,
  HeartHandshake,
  Lock,
  MessageCircleHeart,
  RotateCcw,
  UsersRound,
} from "lucide-react";
import { useOtomeApi } from "../../api";
import { HeNoticed } from "../../components/HeNoticed";
import { usePlayerBirthday } from "../../hooks/use-player-birthday";
import { runPath, useReducedMotion } from "../../hooks/use-reader";
import { accentOf } from "../../lib/accent";
import { tapLineRef } from "../../lib/audio";
import { cycleToday, type CycleData } from "../../lib/cycle";
import { CYCLE_STORAGE_KEY, dropStaleCareNotes, readCycle, updateCycle } from "../../lib/cycle-storage";
import {
  fallbackTapKeys,
  homeFace,
  localDay,
  localHour,
  pickLine,
  recordTap,
  shownZones,
  skyPhase,
  tapFace,
  tapMode,
  tapPool,
  type TapMode,
} from "../../lib/tap-mood";
import { useOtomeProps } from "../../props";
import type {
  HomeLook,
  HomeShow,
  HomeState,
  HomeView,
  LiId,
  LinesView,
  NoteView,
  PlayerThoughts,
  RunLiView,
  RunView,
} from "../../shared/api-types";
import type { Face } from "../../shared/faces";
import { goodnightOpen } from "../../shared/goodnight";
import { hapticsOn } from "../../shared/haptics";
import { isHearthGuest } from "../../shared/hearth";
import { timeOfDayOf, type TapZone } from "../../shared/home";
import { wornLookUrl } from "../../shared/wardrobe";
import { PALETTE } from "../../theme/tokens";
import type { PhoneOpen } from "../phone/PhoneScreen";
import { faceArt } from "../phone/StickerPicker";
import { FACE_LABEL_KEYS, usePreloadedFaces } from "../reader/FacePlate";
import { CutoutFigure, useParallax, type FigureArt } from "./CutoutFigure";
import { GoodnightSheet, ZzzIcon } from "./GoodnightSheet";
import { HimMeToggle } from "./HimMeToggle";
import { HomeLayers } from "./HomeLayers";
import { HomeLiPicker } from "./HomeLiPicker";
import { MoodChip } from "./MoodChip";
import { NoteCard, useLineVoice, type NoteStatus } from "./NoteCard";
import { RoughDaySheet } from "./RoughDaySheet";
import { ThoughtBubbleIcon, ThoughtsSheet } from "./ThoughtsSheet";

export const homeQueryKey = (runKey: string) => ["otome-forge", "home", runKey] as const;
export const linesQueryKey = (runKey: string, li: LiId) => ["otome-forge", "lines", runKey, li] as const;

const fetchHome = (otome: ReturnType<typeof useOtomeApi>, runKey: string) =>
  otome.get<HomeView>(`${runPath(runKey)}/home`);

/** While a cut-out is on its way, Home asks again this often (the server never waits for one). */
const CUTOUT_POLL_MS = 10_000;
/** While a love interest is noticing her new look (P19, written in the background), Home asks again this often. */
const NOTICING_POLL_MS = 3_000;

/** A cut-out Home shows is on its way: the look's, (on him) one of his faces', or a figurine's or its paint (#2138). */
const cutoutComing = (view: HomeView | undefined) =>
  view?.look?.cutoutState === "pending" ||
  (view?.show === "him" && Object.values(view.faces).some((face) => face?.cutoutState === "pending")) ||
  !!view?.figurines?.some((figurine) => figurine.cutting || figurine.art?.state === "pending");

/**
 * Home, read again on every visit: the story changes it while Home is away (a rupture that opens or is repaired, a
 * new stage, a CG), and the host keeps an answer fresh for 30 s.
 */
export function useHome(runKey: string) {
  const otome = useOtomeApi();
  return useQuery({
    queryKey: homeQueryKey(runKey),
    queryFn: () => fetchHome(otome, runKey),
    refetchOnMount: "always",
    refetchInterval: (query) =>
      query.state.data?.noticing ? NOTICING_POLL_MS : cutoutComing(query.state.data) ? CUTOUT_POLL_MS : false,
  });
}

/**
 * The love interest Home is about (the player's pick, else the first of the cast), for the top bar's Home button. Reads
 * Home's cached answer without asking for it.
 */
export function useHomeLi(runKey: string | null, view: RunView | null): RunLiView | null {
  const otome = useOtomeApi();
  const { data } = useQuery({
    queryKey: homeQueryKey(runKey ?? ""),
    queryFn: () => fetchHome(otome, runKey ?? ""),
    enabled: false,
  });
  return view?.lis.find((li) => li.id === data?.li) ?? view?.lis[0] ?? null;
}

// One note request per run, love interest, local day and rupture state on this page, kept once it lands (a read of
// Home that started before it finished may still answer "no note yet") until the rupture state changes, and the
// failures that wait for Try again.
const noteRequests = new Map<string, Promise<NoteView>>();
const noteFailures = new Map<string, unknown>();

const BUBBLE_MS = 4_600;
/** How long a locked button's note stays after a press. */
const LOCKED_NOTE_MS = 7_000;
const MINUTE_MS = 60_000;

/** The time, once a minute: the tint, the part of the day and the local day follow it (Remind Me's today too). */
export function useMinute(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), MINUTE_MS);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/**
 * The period tracker as this browser holds it (Home, Remind Me and Settings → Tracker), kept in step with other tabs
 * and windows: a change there, Delete all included, arrives as a `storage` event. `update` applies a change to the
 * stored copy as it is now (C/lib/cycle-storage.ts updateCycle), so nothing deleted elsewhere is written back, and
 * says whether this browser kept it; `reload` reads it again.
 */
export function useCycle() {
  const [cycle, setCycle] = useState<CycleData>(() => readCycle());
  const held = useRef(cycle);
  // True while this browser has kept none of this screen's changes: the screen's copy is then the only one.
  const heldOnly = useRef(false);
  const reload = useCallback(() => {
    heldOnly.current = false;
    held.current = readCycle();
    setCycle(held.current);
  }, []);
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === CYCLE_STORAGE_KEY) reload();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [reload]);
  const update = (change: (data: CycleData) => CycleData): boolean => {
    const { data, kept } = updateCycle(held.current, heldOnly.current, change);
    heldOnly.current = !kept;
    held.current = data;
    setCycle(data);
    return kept;
  };
  return { cycle, update, reload };
}

const uncut = (url: string): HomeLook => ({ url, source: "look", cutoutState: "uncut" });

/**
 * Her worn look before Home's own answer for her arrives (Him / Me was just switched): the cleaned picture the story
 * already keeps for it (the run view's `player.cutouts`), else a cut-out still to come. A generated look stands on a
 * plain backdrop until it is cut out, and that picture is never shown as her (herArt).
 */
const herOwnLook = (player: RunView["player"], url: string): HomeLook => {
  const cutout = player.cutouts?.[url]?.url;
  return cutout
    ? { url, source: "look", cutout, cutoutState: "ready" }
    : { url, source: "look", cutoutState: "pending" };
};

/**
 * Her figure: her cleaned look, or her avatar. A look whose cut-out is still on its way shows no picture yet (her
 * initials stand in, and Home asks again until it lands), never the uncut one with its backdrop.
 */
const herArt = (look: HomeLook | null): FigureArt | null =>
  look?.source === "look" && !look.cutout && look.cutoutState === "pending" ? null : toFigureArt(look);

/**
 * The figure's art with what to show if it fails to load: a cut-out steps down to its uncut image (the slow pan), and
 * that to `then` (a painted face to his plain look), before the figure falls back to initials. The Hearth stands its
 * guest up with it too (#2542).
 */
export function toFigureArt(
  art: { url: string; cutout?: string; source?: HomeLook["source"] } | null,
  then: FigureArt | null = null,
): FigureArt | null {
  if (!art?.url) return then;
  const uncut: FigureArt = {
    url: art.url,
    cut: false,
    kind: art.source === "avatar" ? "avatar" : "look",
    ...(then ? { fallback: then } : {}),
  };
  return art.cutout ? { url: art.cutout, cut: true, kind: "look", fallback: uncut } : uncut;
}

interface HomeScreenProps {
  runKey: string;
  view: RunView;
  /** Opens the phone: a thread (Reply quotes the note), or null for the thread list. */
  onOpenPhone: (open: PhoneOpen | null) => void;
  onOpenRemind: () => void;
  /** #2542: opens the Hearth; the door only calls it once the Hearth is unlocked. */
  onOpenHearth: () => void;
}

export function HomeScreen({ runKey, view, onOpenPhone, onOpenRemind, onOpenHearth }: HomeScreenProps) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const queryClient = useQueryClient();
  const { timeZone } = useOtomeProps();
  const reduced = useReducedMotion();
  const parallax = useParallax(!reduced);
  const home = useHome(runKey);
  const now = new Date(useMinute());
  const hour = localHour(timeZone, now);
  const part = timeOfDayOf(hour);
  const sky = skyPhase(hour);
  const day = localDay(timeZone, now);

  const data = home.data ?? null;
  const li = view.lis.find((item) => item.id === data?.li) ?? view.lis[0] ?? null;
  // The home view answers for its own `li` (null only without a cast).
  const about = data && li && (data.li ?? li.id) === li.id ? data : null;
  const show: HomeShow = data?.show ?? "him";
  const note = about?.note ?? null;
  const accent = li ? accentOf(li) : PALETTE.rose;

  // His lines: the pack for his stage once it exists, the nearest one until then (else the catalog's lines). Read
  // again on every visit, as Home is: a rupture or a new stage changes them.
  const lines = useQuery({
    queryKey: linesQueryKey(runKey, li?.id ?? ""),
    enabled: !!li,
    refetchOnMount: "always",
    queryFn: () => otome.get<LinesView>(`${runPath(runKey)}/lis/${encodeURIComponent(li?.id ?? "")}/lines`),
  });
  const ownLines = lines.data ?? null;
  const rupture = about?.rupture ?? ownLines?.rupture ?? false;

  // The message of the day
  const noteKey = li ? `${runKey} ${li.id} ${day} ${about?.rupture ? "curt" : "warm"}` : "";
  const [noteState, setNoteState] = useState<{ key: string; error: unknown } | null>(null);
  /** Home's polite live region: a tap's line, and the day's note when it arrives. */
  const [announce, setAnnounce] = useState("");

  const writeNote = (key: string, liId: LiId, name: string) => {
    setNoteState(null);
    let request = noteRequests.get(key);
    if (!request) {
      request = otome
        .post<{ note: NoteView }>(`${runPath(runKey)}/home/note`, { li: liId })
        .then((answer) => answer.note);
      noteRequests.set(key, request);
      request.catch(() => noteRequests.delete(key));
    }
    request.then(
      (written) => {
        noteFailures.delete(key);
        queryClient.setQueryData<HomeView>(homeQueryKey(runKey), (current) =>
          current && current.li === liId ? { ...current, note: written } : current,
        );
        // The writing status gives way to the note itself, which no live region holds: say it once.
        setAnnounce(t("ui.otomeForge.home.noteArrived", { name, text: written.text }));
      },
      (error: unknown) => {
        noteFailures.set(key, error);
        setNoteState({ key, error });
      },
    );
  };

  useEffect(() => {
    if (!about || !li) return;
    // The other rupture state's note is stale now (the server replaced or will replace it): coming back to that state
    // later today asks for a new one instead of bringing the old one back.
    const other = `${runKey} ${li.id} ${day} ${about.rupture ? "warm" : "curt"}`;
    noteRequests.delete(other);
    noteFailures.delete(other);
    // #2459: an ended story writes no new note; one already written still shows.
    if (about.note || home.isFetching || view.ended) return;
    const failure = noteFailures.get(noteKey);
    if (failure !== undefined) setNoteState({ key: noteKey, error: failure });
    else writeNote(noteKey, li.id, li.name);
    // Asked for when Home's answer for this love interest and day has none.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [about, home.isFetching, noteKey]);

  // A new local day while Home is open brings a new note.
  const shownDay = useRef(day);
  useEffect(() => {
    if (shownDay.current === day) return;
    shownDay.current = day;
    void queryClient.invalidateQueries({ queryKey: homeQueryKey(runKey) });
  }, [day, queryClient, runKey]);

  const noteStatus: NoteStatus | null = note
    ? { kind: "ready", note }
    : noteState?.key === noteKey
      ? {
          kind: "failed",
          message: otome.errorMessage(noteState.error),
          onRetry: () => {
            if (!li) return;
            noteFailures.delete(noteKey);
            writeNote(noteKey, li.id, li.name);
          },
        }
      : about && !view.ended
        ? { kind: "writing" }
        : null;

  // Who is on Home: applied at once, saved, then read back (the look and note follow the choice)
  const saving = useRef(0);
  const [saveError, setSaveError] = useState<string | null>(null);
  const save = async (patch: Partial<HomeState>) => {
    const mine = ++saving.current;
    setSaveError(null);
    const key = homeQueryKey(runKey);
    await queryClient.cancelQueries({ queryKey: key });
    queryClient.setQueryData<HomeView>(key, (current) =>
      current
        ? {
            ...current,
            ...patch,
            // Another love interest: his note, faces, lines, CG and photo arrive with the next answer.
            ...(patch.li && patch.li !== current.li
              ? {
                  note: null,
                  faces: {},
                  lines: { ready: false },
                  rupture: false,
                  backdrop: current.backdrop?.kind === "cg" ? null : current.backdrop,
                  photo: null,
                }
              : {}),
          }
        : current,
    );
    try {
      const { home: saved } = await otome.post<{ home: HomeState }>(`${runPath(runKey)}/home/set`, patch);
      if (mine !== saving.current) return;
      queryClient.setQueryData<HomeView>(key, (current) => (current ? { ...current, ...saved } : current));
    } catch (failure) {
      if (mine !== saving.current) return;
      setSaveError(otome.errorMessage(failure, "ui.otomeForge.home.saveFailed"));
    }
    if (mine === saving.current) void queryClient.invalidateQueries({ queryKey: key });
  };

  // Taps: a line written in advance, at once, with no request. Each love interest's own: picking another starts his
  // taps afresh, and a bubble shows only beside the one who said it.
  const taps = useRef<number[]>([]);
  const lastLine = useRef<string | null>(null);
  const voice = useLineVoice();
  const [bubble, setBubble] = useState<{ id: number; li: LiId; text: string; mode: TapMode; face: Face } | null>(null);
  const tapsFor = li?.id;
  useEffect(() => {
    taps.current = [];
    lastLine.current = null;
    setBubble(null);
  }, [tapsFor]);
  // His tap line goes with his bubble: another love interest or Me cuts it short, as the next tap does.
  useEffect(() => {
    if (voice.active?.startsWith("tap:")) voice.stop();
    // Only when who is on Home changes, never because a line started.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tapsFor, show]);
  useEffect(() => {
    if (!bubble) return;
    const timer = setTimeout(() => setBubble((current) => (current?.id === bubble.id ? null : current)), BUBBLE_MS);
    return () => clearTimeout(timer);
  }, [bubble]);
  const onTap = (zone: TapZone) => {
    if (!li) return;
    const at = Date.now();
    taps.current = recordTap(taps.current, at);
    const mode = tapMode(taps.current, at, rupture);
    const own = tapPool(ownLines, zone, part, mode);
    const pool = own.length ? own : fallbackTapKeys(zone, mode).map((key) => t(key));
    const line = pickLine(pool, lastLine.current);
    if (!line) return;
    lastLine.current = line;
    // #2152: a fond touch shows the face his pack names for the zone.
    const face = tapFace(ownLines, zone, mode);
    setBubble((current) => ({ id: (current?.id ?? 0) + 1, li: li.id, text: line, mode, face }));
    setAnnounce(t("ui.otomeForge.home.said", { name: li.name, line }));
    // Voiced in his voice when the settings voice him; the next tap cuts it short. Cached by its words.
    const spoken = { speaker: li.name, text: line };
    if (voice.can(spoken)) voice.play(tapLineRef(li.id, line), spoken);
  };

  const [sheet, setSheet] = useState<"rough" | "pick" | "thoughts" | "goodnight" | null>(null);
  // Your thoughts… waiting for the next main chapter (an answer from before 0.8.12 has none).
  const thoughts = data?.thoughts ?? null;
  const thoughtsWaitId = useId();
  const onThoughtsSaved = (saved: PlayerThoughts | null) => {
    queryClient.setQueryData<HomeView>(homeQueryKey(runKey), (current) =>
      current ? { ...current, thoughts: saved } : current,
    );
    setSheet(null);
    setAnnounce(t(saved ? "ui.otomeForge.home.thoughtsSaved" : "ui.otomeForge.home.thoughtsCleared"));
  };

  // The door to the Hearth (#2542): open once someone stands at the rank that makes him a guest
  const hearthOpen = view.lis.some((entry) => isHearthGuest(entry.level));
  const hearthLockId = useId();
  const goodnightLockId = useId();
  /**
   * A locked button was pressed (the Hearth's door, or #2587's Goodnight): its note shows for a while in the one note
   * they share. Each press is a new record, so each starts the while again.
   */
  const [lockedNote, setLockedNote] = useState<{ of: "hearth" | "goodnight" } | null>(null);
  useEffect(() => {
    if (!lockedNote) return;
    const timer = setTimeout(() => setLockedNote(null), LOCKED_NOTE_MS);
    return () => clearTimeout(timer);
  }, [lockedNote]);

  // The period tracker (this browser only): the Rough day window holds the caring message's part on a day it has
  // something to say (#2587), once Home knows whose home it is. Followed in other tabs too, so the part goes as the
  // tracker stops marking the day; a caring message from another day is dropped as the day changes.
  const { cycle } = useCycle();
  const playerBirthday = usePlayerBirthday(day, view, home.data);
  const care = cycleToday(cycle, day);
  useEffect(() => dropStaleCareNotes(day), [day]);
  // His painted faces (cut-outs first) decode ahead, so a tap's face never waits on the network.
  usePreloadedFaces(
    Object.fromEntries(Object.entries(about?.faces ?? {}).map(([name, art]) => [name, art?.cutout ?? art?.url])),
  );

  if (!li) return null;
  const said = bubble?.li === li.id ? bubble : null;
  // #2153: a birthday to celebrate puts a dot on Remind Me (absent from an older server, and when there is none).
  const birthdays = !!data?.celebrate?.length;
  const remindLabel = birthdays ? t("ui.otomeForge.home.remindBirthday") : t("ui.otomeForge.common.screenRemind");
  const thoughtsLabel = t("ui.otomeForge.home.thoughts");
  const hearthLabel = t("ui.otomeForge.common.screenHearth");
  const hearthLocked = t("ui.otomeForge.home.hearthLocked");
  // #2587: Goodnight is his, the love interest on Home: his rank opens it, and a rupture with him holds it shut. An
  // ended story (#2459) gives none, whatever his rank: said first, since no rank reached now would open it.
  const goodnightLabel = t("ui.otomeForge.home.goodnight");
  const goodnightLocked = view.ended
    ? t("ui.otomeForge.home.goodnightLockedEnded")
    : !goodnightOpen(li.level)
      ? t("ui.otomeForge.home.goodnightLockedLevel", { name: li.name })
      : rupture
        ? t("ui.otomeForge.home.goodnightLockedRupture", { name: li.name })
        : null;
  const lockedWords =
    lockedNote?.of === "hearth" ? (hearthOpen ? null : hearthLocked) : lockedNote ? goodnightLocked : null;

  // The figure. The cached look belongs to whoever it pictures: right after Him / Me flips, the other one's look is
  // still cached, so each side checks the URL before using it. His face (homeFace) when painted, cut-out first.
  const cached = data?.look ?? null;
  const pictures = (url: string | undefined) => !!url && (cached?.url === url || cached?.cutout === url);
  const face = homeFace(note?.face ?? "", said?.face ?? null, rupture);
  const painted = face ? faceArt(li, face) : null;
  // The look each side wears (the Wardrobe's Wear at home, else the base portrait), as the server names it.
  const himUrl = li.worn?.url ?? li.portrait;
  const herUrl = wornLookUrl(view.player) || undefined;
  const himLook = himUrl ? (pictures(himUrl) ? cached : uncut(himUrl)) : null;
  const herLook =
    cached && !pictures(himUrl) && (cached.source === "avatar" || pictures(herUrl))
      ? cached
      : herUrl
        ? herOwnLook(view.player, herUrl)
        : null;
  const playerName = view.player.name || t("ui.otomeForge.home.me");
  const figureLabel = face
    ? t("ui.otomeForge.reader.faceOf", { name: li.name, face: t(FACE_LABEL_KEYS[face]) })
    : li.name;
  const unread = data?.unread ?? 0;
  const plainArt = toFigureArt(himLook);
  const cleanFace =
    (face ? about?.faces[face]?.cutout : undefined) ?? (painted && li.cut?.includes(painted) ? painted : null);
  const himArt: FigureArt | null = cleanFace
    ? { url: cleanFace, cut: true, kind: "look", ...(plainArt ? { fallback: plainArt } : {}) }
    : plainArt;

  return (
    <div
      ref={parallax.ref}
      className="of-home"
      data-show={show}
      data-sky={sky}
      data-rupture={rupture ? "true" : undefined}
      data-figure={show === "him" && himArt?.kind === "look" ? "look" : "medallion"}
      style={{ "--of-li-accent": accent } as CSSProperties}
      onPointerMove={parallax.onPointerMove}
      onPointerLeave={parallax.onPointerLeave}
    >
      <HomeLayers backdrop={about?.backdrop ?? null} figurines={data?.figurines}>
        <div className="of-home-main">
          <div className="of-home-stage" data-of-guide={show === "him" ? "figure-him" : "figure-me"}>
            {show === "him" ? (
              <CutoutFigure
                key={`him-${li.id}`}
                who="him"
                name={li.name}
                accent={accent}
                art={himArt}
                label={figureLabel}
                face={face}
                mood={rupture ? "cold" : (said?.mode ?? "fond")}
                zones={shownZones(ownLines, view.world.content)}
                onTap={onTap}
              />
            ) : (
              <CutoutFigure
                key="me"
                who="me"
                name={playerName}
                accent={PALETTE.rose}
                art={herArt(herLook)}
                label={t("ui.otomeForge.home.figureMe", { name: playerName })}
              />
            )}
          </div>
          {/* What a love interest noticed about the look she wears (P19), announced when it lands while Me shows. It
              stands in her cell, above her name, and the cell grows to hold it, so it covers neither her name, the
              rail nor the note. */}
          {show === "me" ? (
            <div className="of-home-noticed" aria-live="polite">
              <HeNoticed view={view} noticed={data?.noticed} />
            </div>
          ) : null}
          <div className="of-home-foot">
            {playerBirthday.showAtHome ? (
              <button
                type="button"
                className="of-home-action of-glass of-glass--strong of-player-birthday"
                onClick={onOpenRemind}
              >
                <Cake size={17} strokeWidth={1.9} aria-hidden="true" />
                <span>{t("ui.otomeForge.birthday.playerHome")}</span>
              </button>
            ) : null}
            {saveError ? (
              <p className="of-notice of-notice--error" role="alert">
                {saveError}
              </p>
            ) : null}
            <div className="of-home-plate of-glass" data-of-guide="nameplate">
              <h1 className="of-home-name" tabIndex={-1}>
                {show === "me" ? playerName : li.name}
              </h1>
              {show === "him" && note ? <MoodChip mood={note.mood} /> : null}
            </div>
          </div>
        </div>
      </HomeLayers>

      <div className="of-home-top">
        {home.isError && !data ? (
          <div className="of-note of-note--alert" role="alert">
            <p className="of-note-quiet">{otome.errorMessage(home.error, "ui.otomeForge.home.loadFailed")}</p>
            <button type="button" className="of-note-button" onClick={() => void home.refetch()}>
              <RotateCcw size={14} strokeWidth={2.2} aria-hidden="true" />
              {t("ui.otomeForge.common.retry")}
            </button>
          </div>
        ) : noteStatus ? (
          <NoteCard
            key={li.id}
            liId={li.id}
            name={li.name}
            accent={accent}
            status={noteStatus}
            onReply={(quote) => onOpenPhone({ li: li.id, quote })}
            photo={about?.photo ?? null}
          />
        ) : null}
      </div>

      <div className="of-home-rail">
        <HimMeToggle name={li.name} show={show} onChange={(next) => void save({ show: next })} />
        <button
          type="button"
          className="of-home-action of-glass"
          onClick={() => onOpenPhone(null)}
          data-of-guide="messages"
        >
          <MessageCircleHeart size={17} strokeWidth={1.9} aria-hidden="true" />
          <span>{t("ui.otomeForge.common.screenPhone")}</span>
          {unread > 0 ? (
            <span className="of-home-badge">
              <span aria-hidden="true">{unread}</span>
              <span className="of-visually-hidden">{t("ui.otomeForge.home.unread", { count: unread })}</span>
            </span>
          ) : null}
        </button>
        <button
          type="button"
          className="of-home-action of-glass"
          onClick={() => setSheet("rough")}
          data-of-guide="rough-day"
        >
          <HeartHandshake size={17} strokeWidth={1.9} aria-hidden="true" />
          <span>{t("ui.otomeForge.home.roughDay")}</span>
        </button>
        <button
          type="button"
          className="of-home-action of-glass"
          onClick={() => setSheet("pick")}
          data-of-guide="who-is-home"
        >
          <UsersRound size={17} strokeWidth={1.9} aria-hidden="true" />
          <span>{t("ui.otomeForge.home.whoIsHome")}</span>
        </button>
        {/* Remind Me, Your thoughts… (#2127), Goodnight (#2587) and the Hearth's door (#2542), as round buttons
            in one row at the rail's foot, named for screen readers and in a tooltip. The row always holds these four,
            so nothing on Home moves with the day, and the note keeps its words on the shortest phones. */}
        <div className="of-home-rail-row">
          <button
            type="button"
            className="of-icon-button of-glass of-glass--strong of-home-remind"
            aria-label={remindLabel}
            title={remindLabel}
            onClick={onOpenRemind}
            data-of-guide="remind"
          >
            <CalendarDays size={18} strokeWidth={1.9} aria-hidden="true" />
            {birthdays ? <span className="of-tab-dot" aria-hidden="true" /> : null}
          </button>
          {/* Opens only once Home has answered: before that, thoughts already waiting are unknown, and the window would
              open empty and a Send would replace them unseen. */}
          <button
            type="button"
            className="of-icon-button of-glass of-glass--strong of-home-thoughts"
            aria-label={thoughtsLabel}
            aria-describedby={thoughts ? thoughtsWaitId : undefined}
            aria-disabled={!data}
            title={thoughtsLabel}
            onClick={() => {
              if (data) setSheet("thoughts");
            }}
            data-of-guide="thoughts"
          >
            <ThoughtBubbleIcon />
            {thoughts ? (
              <span className="of-tab-dot">
                <span id={thoughtsWaitId} className="of-visually-hidden">
                  {t("ui.otomeForge.home.thoughtsWaiting")}
                </span>
              </span>
            ) : null}
          </button>
          {/* #2587: Goodnight, locked as the Hearth's door is (aria-disabled, not disabled, so it still takes focus and
              says why). It opens only once Home has answered: before that, whose home it is is not known, and the
              window would ask the first of the cast for his goodnight. */}
          <button
            type="button"
            className="of-icon-button of-glass of-glass--strong of-home-goodnight"
            aria-label={goodnightLabel}
            aria-disabled={!data || !!goodnightLocked}
            aria-describedby={goodnightLocked ? goodnightLockId : undefined}
            title={goodnightLocked ?? goodnightLabel}
            onClick={() => {
              if (goodnightLocked) setLockedNote({ of: "goodnight" });
              else if (data) setSheet("goodnight");
            }}
            data-of-guide="goodnight"
          >
            <ZzzIcon />
            {goodnightLocked ? (
              <span className="of-home-lock">
                <Lock size={9} strokeWidth={2.6} aria-hidden="true" />
                <span id={goodnightLockId} className="of-visually-hidden">
                  {goodnightLocked}
                </span>
              </span>
            ) : null}
          </button>
          {/* #2542: the door to the Hearth, last in the row. aria-disabled, not disabled, so a locked door still takes
              focus and says why. */}
          <button
            type="button"
            className="of-icon-button of-glass of-glass--strong of-home-hearth"
            aria-label={hearthLabel}
            aria-disabled={!hearthOpen}
            aria-describedby={hearthOpen ? undefined : hearthLockId}
            title={hearthOpen ? hearthLabel : hearthLocked}
            onClick={() => {
              if (hearthOpen) onOpenHearth();
              else setLockedNote({ of: "hearth" });
            }}
            data-of-guide="hearth"
          >
            {hearthOpen ? (
              <DoorOpen size={18} strokeWidth={1.9} aria-hidden="true" />
            ) : (
              <>
                <DoorClosed size={18} strokeWidth={1.9} aria-hidden="true" />
                <span className="of-home-lock">
                  <Lock size={9} strokeWidth={2.6} aria-hidden="true" />
                  <span id={hearthLockId} className="of-visually-hidden">
                    {hearthLocked}
                  </span>
                </span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* A locked button's words, shown when it is pressed (the button itself carries them for a screen reader): a
          bubble over his nameplate, for the Hearth's door and Goodnight alike, with the words of whichever was pressed
          last. It stands beside the rail, not in it, and takes no room in the layout, so nothing on Home moves as it
          comes and goes and no button is hidden under it. */}
      <div className="of-live of-home-locked-note" role="status">
        {lockedWords ? (
          <p className="of-notice of-glass of-glass--strong of-home-locked">
            <Lock size={14} strokeWidth={2} aria-hidden="true" />
            <span>{lockedWords}</span>
          </p>
        ) : null}
      </div>

      {said && show === "him" ? (
        <p key={said.id} className="of-home-bubble of-glass of-glass--strong" data-mode={said.mode} aria-hidden="true">
          {said.text}
        </p>
      ) : null}

      <p className="of-visually-hidden" aria-live="polite">
        {announce}
      </p>

      {sheet === "rough" ? (
        <RoughDaySheet
          li={li}
          lines={ownLines}
          care={
            care && data
              ? { runKey, player: view.player, world: view.world, mode: cycle.mode, today: care, dayKey: day }
              : null
          }
          onClose={() => setSheet(null)}
        />
      ) : sheet === "thoughts" ? (
        <ThoughtsSheet runKey={runKey} thoughts={thoughts} onSaved={onThoughtsSaved} onClose={() => setSheet(null)} />
      ) : sheet === "goodnight" ? (
        // One love interest's night, for one local day: another tab that puts someone else on Home, or midnight, opens
        // the window anew for his tonight (a locked one then says why, as the server answers).
        <GoodnightSheet
          key={`${li.id} ${day}`}
          runKey={runKey}
          li={li}
          toys={hapticsOn(view.world)}
          onClose={() => setSheet(null)}
        />
      ) : sheet === "pick" ? (
        <HomeLiPicker
          lis={view.lis}
          current={li.id}
          onClose={() => setSheet(null)}
          onPick={(picked) => {
            setSheet(null);
            if (picked !== li.id) void save({ li: picked });
          }}
        />
      ) : null}
    </div>
  );
}
