// Otome Hearth: the reader. The scene is the painted place (or, without one, a gradient by the beat's music mood), the
// love interest on stage changes face line by line, and the dialogue box sits in the bottom third. A tap, Enter,
// Space, → or PageDown goes on; choices (in a Confrontation, the four stances) take the Next button's place. Panels
// replace the box while a beat is written (with Cancel), when it was stopped or could not be written, before a dark
// chapter (its content tags), at a Confrontation's ending (its card) and at the chapter's end (what it earned). Ease
// off stays at the top for every node not yet finished, written or not. A rupture that opens elsewhere holds a route
// chapter (its next scene, or its gate's end): the reader says with whom, and leads back to the story to make it right.
// A painted story CG takes over the stage when its line comes (components/CgTakeover.tsx), until the scene moves to
// another place (lib/reader-state.ts cgOnLine); the beat's music cue
// plays and each spoken line is voiced (hooks/use-otome-audio.ts), and Auto waits for the voice. Everything works the
// same with no image, music or voice connection. While a scene is written, Who said what? may be played under the
// panel (#2041, WhoSaidWhat.tsx). A side-with choice (#2046) is marked as one, each option names whom it backs, and its
// pick shows the affection it moved with each love interest. A chapter's closing decision (its big choice, #2146) may be
// answered in the player's own words (OwnAnswerDialog.tsx); the draft outlives the dialog until it is sent. A big
// moment's side (#2155) is announced at the chapter's end, waiting in Routes. A recurring side character (Side
// character sprites) stands in their one neutral sprite while they speak, in the speaker's figure slot; one whose
// sprite waits for a tap (Ask before painting, a failure) offers Paint beside the place, with its cost. A main chapter
// whose plan asked about the protagonist (#2503) asks it in Before this chapter (QuestionsDialog.tsx) before its first
// scene is written. #2585: a narration line written with Sound cues on plays its sound as it appears; Auto never waits
// for it. #2924: Edit (beside Rewrite and Ease off) opens the scene's lines read so far in Edit lines
// (EditLinesDialog.tsx), and the Backlog's pencil opens a line's own scene there, returning to the Backlog after.
// #3169: a key image with a film (an animated scene) plays it in the pan's place (components/CgFilm.tsx), the music
// faded out; one that is not ready, failed, or waits for Play says so over the box (FilmNotice.tsx, lib/reader-state.ts
// filmStep), and the player may read on.
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { useTranslation } from "react-i18next";
import { forgeStoryExpressionArt } from "@forge-kit/story-expressions.mjs";
import {
  BookHeart,
  Eye,
  Feather,
  Heart,
  HeartCrack,
  HeartHandshake,
  House,
  Clapperboard,
  Images,
  KeyRound,
  RotateCcw,
  Sparkle,
  Sparkles,
  VolumeX,
  X,
} from "lucide-react";
import { Avatar } from "../../components/Avatar";
import { BackgroundPicker } from "../../components/BackgroundPicker";
import { CgFilm } from "../../components/CgFilm";
import { CgTakeover } from "../../components/CgTakeover";
import { usePaintsByItself } from "../../components/CostHint";
import { DeclinedPanel } from "../../components/DeclinedPanel";
import { PromptReviewDialog } from "../../components/PromptReviewDialog";
import {
  OtomeAudioProvider,
  useAudioSnapshot,
  useMusicCue,
  useOtomeAudio,
  type SpeakOutcome,
} from "../../hooks/use-otome-audio";
import { useOtomeHaptics } from "../../hooks/use-otome-haptics";
import { useFilmFile } from "../../hooks/use-film-file";
import { useReader, useReducedMotion, type ReaderState } from "../../hooks/use-reader";
import { accentOf } from "../../lib/accent";
import {
  canonOption,
  cgOnLine,
  cgOpens,
  filmStep,
  hapticAt,
  lineRef,
  readyUrl,
  sumGrants,
  voiceOf,
  type Voice,
} from "../../lib/reader-state";
import { useOtomeProps } from "../../props";
import type { Grant, LiId, RunLiView, RunView } from "../../shared/api-types";
import { OWN_OPTION, RIDDLE_CHOICE } from "../../shared/arcs";
import { endPictureOn, videosOn } from "../../shared/content";
import { FRIEND_MAX_LEVEL } from "../../shared/friends";
import { FACES, MUSIC_MOODS, type MusicMood } from "../../shared/faces";
import { Backlog } from "./Backlog";
import { ChoicePills, RememberToast } from "./ChoicePills";
import { ConfrontationEnd, StancePills } from "./Confrontation";
import { ContentTagsCard } from "./ContentTagsCard";
import { DialogueBox } from "./DialogueBox";
import { EaseOffDialog } from "./EaseOffDialog";
import { EditLinesDialog } from "./EditLinesDialog";
import { OwnAnswerDialog, type OwnAnswer } from "./OwnAnswerDialog";
import { QuestionsDialog } from "./QuestionsDialog";
import { FilmNotice } from "./FilmNotice";
import { FACE_LABEL_KEYS, FacePlate, QuietCg } from "./FacePlate";
import { ReaderControls, chapterTitle, type CgAskState } from "./ReaderControls";
import { SpeakerPlate, useSpeakerSprite } from "./SpeakerPlate";
import { WhoSaidWhat } from "./WhoSaidWhat";
import { stageNameKey } from "../story/StoryHome";

interface ReaderProps {
  runKey: string;
  chapterKey: string;
  view: RunView;
  /** Opens at this node instead of the first one not read to its end. */
  startNode?: number | null;
  onExit: () => void;
  /** The way out's label when it leads somewhere other than the Story screen (Wish, the Wardrobe, the Album). */
  exitLabel?: string;
  onHome: () => void;
  /** Called once the last node is read, in place of the chapter's end card (a date shows its own ending). */
  onFinished?: () => void;
}

// #3164: the list at a chapter's end takes Space and PageDown to scroll.
const INTERACTIVE = "button, a, input, select, textarea, summary, [role='dialog'], .of-grants";
const ADVANCE_KEYS = new Set(["Enter", " ", "ArrowRight", "PageDown"]);

/** The reader, with the story's audio: OtomeForgeView's when it holds one, its own otherwise. */
export function Reader(props: ReaderProps) {
  return (
    <OtomeAudioProvider run={props.view}>
      <ReaderScene {...props} />
    </OtomeAudioProvider>
  );
}

/** What each audio notice says. #2587: Home's Goodnight window says the sound ones in the same words. */
export const AUDIO_NOTICE_KEYS = {
  musicFailed: "ui.otomeForge.audio.musicFailed",
  chapterMusicFailed: "ui.otomeForge.audio.chapterMusicFailed",
  chapterMusicUnavailable: "ui.otomeForge.audio.chapterMusicUnavailable",
  musicFolderUnavailable: "ui.otomeForge.audio.musicFolderUnavailable",
  voiceFailed: "ui.otomeForge.audio.voiceFailed",
  soundFailed: "ui.otomeForge.audio.soundFailed",
  soundUnavailable: "ui.otomeForge.audio.soundUnavailable",
} as const;

function ReaderScene({ runKey, chapterKey, view, startNode, onExit, exitLabel, onHome, onFinished }: ReaderProps) {
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();
  const audio = useOtomeAudio();
  const { notice: audioNotice, speaking, settings: audioSettings } = useAudioSnapshot();
  // The current line's voice: `outcome` null while it is still to come or playing (Auto waits for it).
  const [voiceState, setVoiceState] = useState<{ key: string; outcome: SpeakOutcome | null }>({
    key: "",
    outcome: null,
  });
  // Auto waits while a story CG's pan or film plays, or the player waits for the film (set below, once the CG is known;
  // a render behind is soon enough).
  const [holding, setHolding] = useState(false);
  const reader = useReader({ runKey, chapterKey, view, startNode, reducedMotion, voice: voiceState, hold: holding });
  const [hidden, setHidden] = useState(false);
  // Story CGs whose pan has played in this visit (`${chapterKey}/${node}r${rewrites}`).
  const [cgShown, setCgShown] = useState<ReadonlySet<string>>(() => new Set());
  // #3169: the films watched (or skipped) in this visit, by URL; the one Play was tapped for; the line Wait was tapped on.
  const [watched, setWatched] = useState<ReadonlySet<string>>(() => new Set());
  const [filmAsked, setFilmAsked] = useState<string | null>(null);
  const [filmWait, setFilmWait] = useState<string | null>(null);
  // Art that failed to load, by URL (sprites, the place, the key image): its description stands in for it.
  const [failedArt, setFailedArt] = useState<ReadonlySet<string>>(() => new Set());
  const artStatus = useCallback(
    (url: string, loaded: boolean) =>
      setFailedArt((failed) => {
        if (loaded ? !failed.has(url) : failed.has(url)) return failed;
        const next = new Set(failed);
        if (loaded) next.delete(url);
        else next.add(url);
        return next;
      }),
    [],
  );
  // The last beat's music, kept while the next beat opens; none until the first beat is ready.
  const lastMood = useRef<MusicMood | undefined>(undefined);
  const [dialog, setDialog] = useState<"log" | "ease" | "own" | { background: string } | "edit" | null>(null);
  /** #2924: the scene Edit lines is open on, the line it starts at, and whether it goes back to the Backlog. */
  const [editing, setEditing] = useState<{ node: number; rewrites: number; focus?: string; back?: true } | null>(null);
  // #2146: the player's own words for a closing decision, kept until sent (`at`: the choice they answer).
  const [ownDraft, setOwnDraft] = useState<OwnAnswer & { at: string }>({ at: "", kind: "dialogue", text: "" });
  // Each love interest's level (and extra stories unlocked, #2025) when the chapter opened, so the end card can say
  // which one rose.
  const [levelsBefore] = useState<LevelsBefore>(
    () => new Map([...view.lis, ...(view.friends ?? [])].map((li) => [li.id, li])),
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const choiceRef = useRef<HTMLButtonElement>(null);
  const showRef = useRef<HTMLButtonElement>(null);
  const cgRef = useRef<HTMLElement>(null);
  const filmRef = useRef<HTMLDivElement>(null);
  const focusInside = useRef(false);

  const chapter = reader.detail?.chapter ?? null;
  const { beat, current } = reader;
  const finishedRef = useRef(onFinished);
  finishedRef.current = onFinished;
  useEffect(() => {
    if (reader.finished) finishedRef.current?.();
  }, [reader.finished]);
  const protagonist = view.player.name;
  const voice = current ? voiceOf(current.segment, view.lis, protagonist) : null;
  const aftermath = current?.kind === "aftermath";
  const text = aftermath ? t("ui.otomeForge.reader.aftermath") : (current?.segment.text ?? "");
  const reading = !!current && !!beat && !reader.finished && !reader.askTags;
  const showUi = !hidden || !reading;
  const pending = reader.pendingChoice;
  const ownAt = `${chapterKey}/${reader.node}/${pending?.id ?? ""}`;
  const ownAnswer: OwnAnswer = ownDraft.at === ownAt ? ownDraft : { kind: "dialogue", text: "" };

  // When the focused control leaves (Next gives way to the choices, a panel is replaced), focus lands on what took
  // its place, so a keyboard or screen reader never falls out of the story. Only while focus was in the reader. A CG's
  // pan holds focus on the picture while the faded UI is inert, then hands it back to the story.
  useEffect(() => {
    const root = rootRef.current;
    if (!focusInside.current || dialog || reader.askQuestions || !root) return;
    const active = document.activeElement;
    // Focus stays on a control in the reader, unless that control is faded (inert) or is the CG once its pan ended.
    const stays =
      !!active &&
      active !== document.body &&
      root.contains(active) &&
      !active.closest("[inert]") &&
      (covered || active !== cgRef.current);
    if (stays) return;
    // One candidate at a time, in this order: a single selector list would take the first match in the document,
    // which is always the header's title.
    const target =
      (covered ? (filmRef.current ?? cgRef.current) : null) ??
      (!showUi ? showRef.current : null) ??
      (pending ? choiceRef.current : null) ??
      nextRef.current ??
      root.querySelector<HTMLElement>("[data-autofocus]") ??
      root.querySelector<HTMLElement>(".of-reader-panel button") ??
      root.querySelector<HTMLElement>("h1");
    target?.focus({ preventScroll: true });
  });

  const advance = () => {
    if (!showUi) setHidden(false);
    else if (film.playing) return;
    else if (cgIntro) endCgIntro();
    // Waiting for the film, a tap still shows the line whole, but stays on it.
    else if (reading && !(film.held && reader.typed)) reader.advance();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || dialog || reader.askQuestions) return;
    if (event.key === "Escape" && !showUi) {
      event.preventDefault();
      setHidden(false);
      return;
    }
    if (event.key === "Escape" && film.playing) {
      event.preventDefault();
      endFilm();
      return;
    }
    const target = event.target as HTMLElement;
    // → and PageDown go on from the Next button too; Enter and Space keep its own click, so nothing advances twice.
    const fromNext = !!target.closest(".of-next") && (event.key === "ArrowRight" || event.key === "PageDown");
    if (!ADVANCE_KEYS.has(event.key) || (target.closest(INTERACTIVE) && !fromNext)) return;
    event.preventDefault();
    advance();
  };

  const openDialog = (next: NonNullable<typeof dialog>) => {
    reader.setAuto(false);
    setDialog(next);
  };

  // The scene keeps the last beat's music while the next one is opened or written; before the first one, whatever was
  // playing (Home's cue) plays on, and a mood the player never hears is never generated.
  if (beat?.musicMood && !reader.preparingBackground) lastMood.current = beat.musicMood;
  const mood = (!reader.preparingBackground && beat?.musicMood) || lastMood.current;
  useMusicCue(
    chapter && mood && view.world.audio.generate && view.world.audio.chapterThemes
      ? { chapterKey: chapter.key, mood, track: chapter.music?.track }
      : mood,
  );
  // The target place stays mounted while its image decodes, before any of its lines are exposed.
  const { place, placeInfo, placeUrl } = reader;
  const canPaint = !!view.world.images.connectionId;
  const paintsByItself = usePaintsByItself(view.world.images);
  const placeState = placeInfo?.art?.state;
  // From its line until the scene moves to another place (it used to stay to the end of the scene).
  // #3154: one the player asked for leaves the scene as it is until it's painted; only a failed one says so in its place.
  const askedState = reader.cg?.asked && !readyUrl(reader.cg.art) ? (reader.cg.art?.state ?? "waiting-consent") : null;
  const askedFailed = askedState === "failed" || askedState === "stopped";
  const cg =
    reader.cg &&
    current &&
    (!askedState || askedFailed) &&
    cgOnLine(reader.timeline, reader.cg, reader.lineIndex, reader.places)
      ? reader.cg
      : null;
  // The one picture a scene can have: on this line or an earlier one (`taken`), or on a later line (`later`).
  const cgAsk: CgAskState =
    reader.painting || askedState === "pending"
      ? "busy"
      : !reader.cg || askedState
        ? "open"
        : cgOpens(reader.timeline, reader.cg) > reader.lineIndex
          ? "later"
          : "taken";
  const cgUrl = readyUrl(cg?.art);
  // #2923: a failed paint names the Explicit pictures connection only when it went to it, kept picture or not.
  const cgExplicitFailed = cg?.art?.state === "failed" && cg.art.connection === "explicit";
  // A painted place offers a repaint while it is the picture on screen (not under a key image); the picture
  // it shows stays until a new one is saved.
  const placeRepaint = placeState === "ready" && !!placeUrl && !cgUrl;
  const placePaint =
    canPaint &&
    placeInfo?.tags.trim() &&
    place &&
    (!placeState ||
      placeState === "waiting-consent" ||
      placeState === "failed" ||
      placeState === "stopped" ||
      placeRepaint)
      ? {
          repaint: placeRepaint,
          retry: placeState === "failed" || placeState === "stopped",
          busy: reader.painting,
          onPaint: () => void reader.paintPlace(placeInfo.name),
        }
      : undefined;
  const cgId = `${chapterKey}/${reader.node ?? 0}r${beat?.rewrites ?? 0}`;
  // The pan plays once per version of a beat in this visit, the first time its line comes.
  const cgIntro = !!cgUrl && reading && !cgShown.has(cgId);
  const endCgIntro = () => {
    if (!cgIntro) return;
    // The film still loads: the reader waits on this line for it, until Continue.
    if (film.late) setFilmWait(reader.lineKey);
    setCgShown((shown) => new Set(shown).add(cgId));
    void reader.markCgSeen();
  };
  // #3169: its film. One waited for doesn't start under a dialog, but as it closes.
  const cgFilm = cgUrl && reading ? (cg?.film ?? null) : null;
  const filmUrl = cgFilm?.url ?? "";
  const canFilm = videosOn(view.world) && !view.ended;
  const endPicture = endPictureOn(view.world);
  // Its file loads from the moment the scene is open, usually lines before the picture comes.
  const filmFile = useFilmFile(reader.cg?.film?.url ?? null);
  const pictureStopped = cg?.art?.state === "failed" || cg?.art?.state === "stopped";
  const film = filmStep({
    film: cgFilm,
    pictureReady: !pictureStopped,
    intro: cgIntro,
    reducedMotion,
    watched: watched.has(filmUrl),
    asked: !!filmUrl && filmAsked === filmUrl,
    waiting: !!reader.lineKey && filmWait === reader.lineKey && !dialog && !reader.review,
    speaking: !!reader.lineKey && voiceState.key === reader.lineKey && voiceState.outcome === null,
    canMake: canFilm,
    loaded: filmFile !== null,
  });
  /** The picture's pan or its film has the stage, and the interface is faded. */
  const covered = cgIntro || film.playing;
  if (holding !== (covered || film.held)) setHolding(covered || film.held);
  /** `shown`: it was watched or skipped; one that could not be shown leaves the picture its pan. */
  const endFilm = (shown = true) => {
    setWatched((urls) => new Set(urls).add(filmUrl));
    setFilmAsked(null);
    setFilmWait(null);
    if (shown) endCgIntro();
  };
  // The music gives way to the film's own sound, and a voice still speaking (Play was tapped) stops.
  useEffect(() => {
    if (!audio || !film.playing) return;
    audio.stopVoice();
    audio.hushMusic(true);
    return () => audio.hushMusic(false);
  }, [audio, film.playing]);
  // A film that got ready while its picture is off screen, later in the same scene, is a toast (use-reader tells of one
  // left behind in an earlier scene).
  const filmState = reader.cg?.film?.state;
  const filmBefore = useRef({ id: cgId, state: filmState });
  useEffect(() => {
    const before = filmBefore.current;
    filmBefore.current = { id: cgId, state: filmState };
    if (before.id !== cgId || before.state !== "pending" || filmState !== "ready") return;
    if (!cgFilm && cgShown.has(cgId)) reader.notify({ kind: "film" });
    // Once per change of the film.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cgId, filmState]);
  const firstChoice = pending && beat ? canonOption(beat, pending) : null;
  // Whom a Confrontation faces: the opponent the server set (not whoever spoke last), else the chapter's own.
  const facingId = reader.confrontation?.li ?? chapter?.li ?? chapter?.lead;
  const facing = view.lis.find((li) => li.id === facingId) ?? null;
  // Phone stickers may use uncut originals. The stage accepts only faces authorized by the run's cutout metadata. A
  // look's first-wear scene stands him in that look, with its own faces and cut-outs, whatever he wears now. Until that
  // look is painted there is no picture of him in it: his worn look stands in, and the scene's art polls (lookComing)
  // until the new one lands; a look left waiting for Paint keeps the worn look for the whole scene.
  // #2509: every scene stands him in the look it dresses him in the same way (reader.looks, kept from the chapter's last
  // scene until this one's read answers; see lib/reader-state.ts stageLooks for its ponytail).
  const stageLi = reader.onStage.li && { ...reader.onStage.li, ...reader.looks?.[reader.onStage.li.id] };
  const onStageLi = stageLi
    ? {
        ...stageLi,
        expressions: Object.fromEntries(
          Object.entries(stageLi.expressions ?? {}).filter(([, url]) => !!url && stageLi.cut?.includes(url)),
        ),
      }
    : null;
  const otherSpeaker = voice?.kind === "other" && !voice.thought ? voice.name : null;
  // A recurring side character's own sprite (SceneArt.sides) comes first; else an Engine card's, as before.
  const side = otherSpeaker ? reader.sceneArt?.sides?.[otherSpeaker] : undefined;
  // #2458: a friend stands in the line's face once their faces are painted.
  const sideFace = side?.friend && current?.segment.expression ? side.faces?.[current.segment.expression] : undefined;
  // A face that fails to load gives way to their base sprite, which may still load.
  const sideUrl = [sideFace, side?.url].find((url): url is string => !!url && !failedArt.has(url)) ?? null;
  const speaker = useSpeakerSprite(cg || sideUrl ? null : otherSpeaker, reader.lineKey);
  const sideState = side?.art?.state;
  // A painted sprite on screen (not under a key image) can be painted again, as the place can; it stays until the new
  // one is saved.
  const sideRepaint = sideState === "ready" && !!sideUrl && !cg && !side?.friend;
  const sidePaint =
    canPaint &&
    side &&
    !side.friend &&
    otherSpeaker &&
    (sideState === "waiting-consent" || sideState === "failed" || sideState === "stopped" || sideRepaint)
      ? {
          name: otherSpeaker,
          repaint: sideRepaint,
          retry: sideState === "failed" || sideState === "stopped",
          busy: reader.painting,
          onPaint: () => void reader.paintSide(side.key, otherSpeaker, sideRepaint),
        }
      : undefined;
  const stageArt = forgeStoryExpressionArt(
    { art: onStageLi?.worn?.url ?? onStageLi?.portrait ?? "", expressions: onStageLi?.expressions ?? {} },
    { expression: reader.onStage.face },
    FACES,
  ).art;
  const usesCharacterSprite =
    !cg && (otherSpeaker ? !!(sideUrl ?? speaker.url) : !!stageArt && !failedArt.has(stageArt));
  const placeOnScreen = !!placeUrl && !failedArt.has(placeUrl);
  const cgOnScreen = !!cgUrl && !failedArt.has(cgUrl);

  // Each new line is voiced when the settings voice its speaker; leaving the line stops it. Narration, thoughts and
  // the aftermath line never are.
  const voiceable = !!audio && reading && !aftermath && !!current && audio.wouldSpeak(current.segment);
  // #3169: a film that plays as the picture comes has its own sound first; the line is voiced after it.
  const filmFirst = film.playing && cgIntro;
  const voicedKey = voiceable && !filmFirst ? reader.lineKey : "";
  const currentRef = reader.currentRef;
  const segment = current?.segment ?? null;
  useEffect(() => {
    if (!audio || !voicedKey || !segment) return;
    let live = true;
    setVoiceState({ key: voicedKey, outcome: null });
    void audio.speak(segment, currentRef).then((outcome) => {
      if (live) setVoiceState({ key: voicedKey, outcome });
    });
    return () => {
      live = false;
      audio.stopVoice();
    };
    // Once per line: the segment and ref belong to the line key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audio, voicedKey]);

  // #2585: a narration line's sound cue plays as the line appears, as soon as its clip is ready (it is made ahead
  // below); leaving the line lets a clip that is not ready go. Nothing waits for it: Auto goes on as without it. The
  // line asks once: Mute and the effects volume are playSound's to ask about, as the line appears and as its clip is
  // ready, so muting and unmuting on a line never starts its sound again (a sound that plays cannot be stopped).
  const soundedKey =
    !!audio && reading && !filmFirst && !aftermath && !!current?.segment.sound && audio.audioSettings.soundCues
      ? reader.lineKey
      : "";
  useEffect(() => {
    if (!audio || !soundedKey || !segment) return;
    return audio.playSound(segment);
    // Once per line: the segment belongs to the line key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audio, soundedKey]);

  // This line and the ones after it are voiced ahead, in order, so each plays as its text starts (the controller skips
  // the ones nobody voices, and a line already asked for). This line comes first: one held by its place's backdrop is
  // not spoken yet, so it must not wait behind the lines after it. Leaving the scene lets the rest go. #2585: the
  // controller makes their sound cues ahead from the same list.
  const { timeline, lineIndex, refBase } = reader;
  useEffect(() => {
    if (!audio || !timeline || lineIndex < 0) return;
    audio.prepare(
      timeline.lines
        .map((line, index) => ({ line, index }))
        .slice(lineIndex)
        .flatMap(({ line, index }) =>
          line.kind === "aftermath" ? [] : [{ segment: line.segment, ref: lineRef(timeline, index, refBase) }],
        ),
    );
    return () => audio.prepare([]);
  }, [audio, timeline, lineIndex, refBase, audioSettings]);

  // The toys play the newest cue up to this line, from the line it is on, and loop until a later line's cue
  // replaces it; leaving the scene (or its end, or the tags card) lets them go. A beat starts still.
  const haptics = useOtomeHaptics();
  const cue = reading && !aftermath && reader.timeline ? hapticAt(reader.timeline, reader.lineIndex) : null;
  const hapticKey = cue && reader.position ? `${reader.position.id}:${cue.index}` : "";
  const hapticCues = cue?.cues;
  useEffect(() => {
    if (!haptics || !hapticKey || !hapticCues) return;
    haptics.play(hapticKey, hapticCues);
    return () => haptics.release(hapticKey);
    // Once per cue: the cues belong to the key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [haptics, hapticKey]);

  // Music, a voice or (#2585) a sound cue that could not play says so once per kind in this visit, and the scene goes
  // on. The story's audio outlives the reader, so a notice it already held when this visit began (Home's music, an
  // earlier chapter's voice) is not this visit's news. Music that could not be generated (after its tries) offers Try
  // again: a fresh round of tries for the music playing now, whose failure is said again. Its Dismiss lets a later
  // failure say so too.
  const noticeId = audioNotice?.id ?? 0;
  const [noticesFrom] = useState(noticeId);
  const noticed = useRef(new Set<string>());
  const notify = reader.notify;
  useEffect(() => {
    if (!audioNotice || noticeId <= noticesFrom || noticed.current.has(audioNotice.kind)) return;
    const { kind } = audioNotice;
    noticed.current.add(kind);
    const music = kind === "musicFailed" || kind === "chapterMusicFailed";
    const release = () => noticed.current.delete(kind);
    notify({
      kind: "audio",
      text: t(AUDIO_NOTICE_KEYS[kind]),
      ...(music
        ? {
            retry: () => {
              release();
              audio?.retryMusic();
            },
            dismiss: release,
          }
        : {}),
    });
    // Once per notice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noticeId]);

  /** What the polite live region says for a new line: who, how he looks as he says it, and the line. */
  const announcement = (line: Voice): string => {
    if (covered) {
      return cg?.cast.length
        ? t("ui.otomeForge.reader.cgLabel", { names: cg.cast.join(", ") })
        : t("ui.otomeForge.reader.cgLabelPlain");
    }
    if (line.kind === "narration") return text;
    if (line.kind === "protagonist") {
      return line.thought
        ? t("ui.otomeForge.reader.announceThought", { text })
        : t("ui.otomeForge.reader.announceLine", { name: protagonist, text });
    }
    if (line.kind === "other") return t("ui.otomeForge.reader.announceLine", { name: line.name, text });
    if (line.thought) return t("ui.otomeForge.reader.announceHisThought", { name: line.li.name, text });
    const { face, speaking } = reader.onStage;
    return face && speaking
      ? t("ui.otomeForge.reader.announceLineFace", { name: line.li.name, face: t(FACE_LABEL_KEYS[face]), text })
      : t("ui.otomeForge.reader.announceLine", { name: line.li.name, text });
  };

  return (
    <div
      ref={rootRef}
      className="of-reader"
      // A click on the stage or the dialogue box focuses the reader itself, so the keys go on working after it.
      tabIndex={-1}
      data-hidden={!showUi}
      data-cg={cgUrl ? (covered ? "intro" : "shown") : undefined}
      data-picture={!!(cgUrl || placeUrl)}
      onKeyDown={onKeyDown}
      onFocus={() => {
        focusInside.current = true;
      }}
      onBlur={(event) => {
        const next = event.relatedTarget as Node | null;
        const left = event.target as Element;
        // A control that unmounts while focused leaves without a blur, or with its node already gone; one the CG's pan
        // made inert loses focus to it, not to the page.
        if ((!next || !rootRef.current?.contains(next)) && left.isConnected && !left.closest("[inert]"))
          focusInside.current = false;
      }}
    >
      <div className="of-reader-scene" aria-hidden="true">
        {MUSIC_MOODS.map((name) => (
          <div key={name} className="of-mood" data-mood={name} data-on={name === (mood ?? "tender")} />
        ))}
        <PlaceBackdrop
          id={reader.backgroundKey}
          url={placeUrl}
          onSettled={reader.backgroundSettled}
          onArtStatus={artStatus}
        />
        <div className="of-reader-motes" />
        <div className="of-reader-vignette" />
      </div>
      {cgUrl && cg ? (
        <CgTakeover
          key={cgId}
          ref={cgRef}
          url={cgUrl}
          names={cg.cast}
          intro={cgIntro && !film.playing}
          reducedMotion={reducedMotion}
          onIntroEnd={endCgIntro}
          onArtStatus={artStatus}
        />
      ) : null}
      {film.playing && cg ? (
        <CgFilm
          key={filmUrl}
          ref={filmRef}
          src={filmFile ?? filmUrl}
          names={cg.cast}
          volume={audio?.audioSettings.sfxVolume ?? 1}
          muted={audio ? audio.audioSettings.muted || audio.audioSettings.sfxVolume <= 0 : false}
          onEnd={endFilm}
          onFail={() => endFilm(false)}
        />
      ) : null}

      {showUi ? (
        <ReaderControls
          chapter={chapter}
          lis={[...view.lis, ...(view.friends ?? [])]}
          node={reader.node}
          nodeCount={reader.nodeCount}
          replay={!!reader.position?.replay && reading}
          place={reading ? place : undefined}
          imageDescription={
            // It stands in for a picture that isn't there: the place's tags without a background on screen (a key image
            // on screen covers it too), a key image's brief (its written prompt, else its line) until its
            // picture shows.
            // Art that failed to load is none.
            reading && !usesCharacterSprite
              ? [
                  !placeOnScreen && !cgOnScreen ? placeInfo?.tags : "",
                  // Until its prompt is written, the line it opens on says what it shows.
                  cg && !cgOnScreen
                    ? cg.brief ||
                      cg.prompt?.text ||
                      reader.timeline?.lines.find((line) => line.main >= cg.at)?.segment.text
                    : "",
                ]
                  .filter(Boolean)
                  .join("\n")
              : undefined
          }
          placePaint={placePaint}
          cgPaint={
            // A key image on screen can be painted again; one whose repaint failed keeps its picture and a Retry.
            reading && cg && cgUrl && canPaint
              ? {
                  retry: cg.art?.state === "failed" || cg.art?.state === "stopped",
                  explicitFailed: cgExplicitFailed,
                  film: canFilm && !!cg.film,
                  endPicture,
                  busy: reader.painting || cg.art?.state === "pending",
                  onPaint: () => void reader.paintCg(),
                }
              : undefined
          }
          cgAsk={
            reading && canPaint && reader.canAskCg ? { state: cgAsk, onPaint: () => void reader.askCg() } : undefined
          }
          sidePaint={reading ? sidePaint : undefined}
          onPlaceBackground={() => place && openDialog({ background: placeInfo?.name ?? place })}
          tags={reader.tags}
          reading={reading}
          auto={reader.auto}
          onAuto={() => reader.setAuto(!reader.auto)}
          canSkip={reader.canSkip}
          onSkip={reader.skip}
          onLog={() => openDialog("log")}
          onHide={() => {
            reader.setAuto(false);
            setHidden(true);
          }}
          canRewrite={reader.canRewrite}
          rewriteBlocked={reader.rewriteBlocked}
          rewritePaints={paintsByItself}
          rewriteFilms={canFilm && !!beat?.cg?.film}
          endPicture={endPicture}
          onRewrite={() => void reader.rewrite()}
          canEdit={reader.canEdit}
          onEdit={() => {
            if (reader.node === null || !beat) return;
            setEditing({ node: reader.node, rewrites: beat.rewrites });
            openDialog("edit");
          }}
          canEaseOff={reader.canEaseOff}
          onEaseOff={() => openDialog("ease")}
          onExit={onExit}
          inert={covered}
        />
      ) : null}

      <div className="of-reader-stage" onClick={advance}>
        {cgUrl ? null : cg ? (
          <QuietCg
            names={cg.cast}
            state={cg.art?.state}
            explicitFailed={cgExplicitFailed}
            film={canFilm && !!cg.film}
            endPicture={endPicture}
            busy={reader.painting}
            onPaint={canPaint ? () => void reader.paintCg() : undefined}
          />
        ) : otherSpeaker && sideUrl ? (
          <SpeakerPlate
            key={reader.lineKey}
            name={otherSpeaker}
            url={sideUrl}
            cut={side?.cut === true}
            onError={() => artStatus(sideUrl, false)}
          />
        ) : otherSpeaker ? (
          <SpeakerPlate key={reader.lineKey} name={otherSpeaker} url={speaker.url} onError={speaker.onError} />
        ) : (
          <FacePlate
            li={onStageLi}
            face={reader.onStage.face}
            speaking={reader.onStage.speaking}
            onArtStatus={artStatus}
          />
        )}
        <div className="of-toasts" aria-live="polite">
          {reader.toasts.map((toast) =>
            toast.kind === "remember" ? (
              <RememberToast key={toast.id} name={view.lis.find((li) => li.id === toast.li)?.name ?? null} />
            ) : toast.kind === "cg" ? (
              <p key={toast.id} className="of-toast of-toast--cg">
                <Images size={15} strokeWidth={1.8} aria-hidden="true" />
                <span>
                  {t("ui.otomeForge.reader.cgNew")}
                  <span className="of-toast-note"> · {t("ui.otomeForge.reader.cgNewNote")}</span>
                </span>
              </p>
            ) : toast.kind === "film" ? (
              <p key={toast.id} className="of-toast of-toast--cg">
                <Clapperboard size={15} strokeWidth={1.8} aria-hidden="true" />
                <span>
                  {t("ui.otomeForge.reader.filmNew")}
                  <span className="of-toast-note"> · {t("ui.otomeForge.reader.cgNewNote")}</span>
                </span>
              </p>
            ) : toast.kind === "affection" ? (
              <AffectionToast key={toast.id} li={view.lis.find((li) => li.id === toast.li)} amount={toast.amount} />
            ) : toast.kind === "audio" ? (
              <p key={toast.id} className={`of-toast of-toast--audio${toast.retry ? " of-toast--held" : ""}`}>
                <VolumeX size={14} strokeWidth={2} aria-hidden="true" />
                {toast.text}
                {toast.retry ? (
                  <>
                    <button
                      type="button"
                      className="of-button of-button--text of-button--small"
                      onClick={(event) => {
                        event.stopPropagation();
                        reader.dismissToast(toast.id);
                        toast.retry?.();
                      }}
                    >
                      {t("ui.otomeForge.common.retry")}
                    </button>
                    <button
                      type="button"
                      className="of-icon-button"
                      aria-label={t("ui.otomeForge.reader.dismiss")}
                      onClick={(event) => {
                        event.stopPropagation();
                        reader.dismissToast(toast.id);
                        toast.dismiss?.();
                      }}
                    >
                      <X size={14} strokeWidth={2} aria-hidden="true" />
                    </button>
                  </>
                ) : null}
              </p>
            ) : (
              <p key={toast.id} className="of-toast of-toast--starlight">
                <Sparkle size={14} strokeWidth={1.6} fill="currentColor" aria-hidden="true" />
                {t("ui.otomeForge.reader.starlightEarned", { amount: toast.amount })}
              </p>
            ),
          )}
        </div>
      </div>

      <div className="of-reader-bottom" inert={covered}>
        {showUi && cgFilm && film.offer ? (
          <FilmNotice
            film={cgFilm}
            offer={film.offer}
            waiting={film.held}
            onWait={() => setFilmWait(reader.lineKey)}
            onContinue={() => {
              setFilmWait(null);
              setFilmAsked(null);
              reader.advance();
            }}
            onPlay={() => setFilmAsked(filmUrl)}
            onAgain={() => void reader.makeFilm()}
          />
        ) : null}
        {!showUi ? (
          <button
            ref={showRef}
            type="button"
            className="of-icon-button of-glass of-reader-show"
            aria-label={t("ui.otomeForge.reader.show")}
            title={t("ui.otomeForge.reader.show")}
            onClick={() => setHidden(false)}
          >
            <Eye size={18} strokeWidth={2} aria-hidden="true" />
          </button>
        ) : (
          <BottomPanel
            reader={reader}
            view={view}
            text={text}
            voice={voice}
            aftermath={aftermath}
            nextRef={nextRef}
            choiceRef={choiceRef}
            firstChoice={firstChoice}
            levelsBefore={levelsBefore}
            facing={facing}
            covered={covered}
            held={film.held}
            onAdvance={advance}
            onExit={onExit}
            exitLabel={exitLabel}
            onHome={onHome}
            ownEnding={!!onFinished}
            onEaseOff={() => openDialog("ease")}
            onOwnAnswer={() => openDialog("own")}
          />
        )}
      </div>

      <p className="of-visually-hidden" aria-live="polite">
        {reading && voice ? announcement(voice) : ""}
      </p>

      {dialog === "log" ? (
        <Backlog
          entries={reader.log}
          lis={view.lis}
          protagonist={protagonist}
          starred={reader.starred}
          onStar={reader.star}
          voice={
            audio
              ? {
                  can: (entry) => entry.line.kind !== "aftermath" && audio.wouldSpeak(entry.line.segment),
                  play: (entry) => audio.speak(entry.line.segment, entry.ref),
                  stop: () => audio.stopVoice(),
                  speaking,
                }
              : undefined
          }
          onEdit={
            view.ended
              ? undefined
              : ({ key, edit }) => {
                  if (!edit) return;
                  setEditing({ node: edit.node, rewrites: edit.rewrites, focus: key, back: true });
                  setDialog("edit");
                }
          }
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === "edit" && editing ? (
        <EditLinesDialog
          entries={reader.log}
          scene={editing}
          protagonist={protagonist}
          cast={[...view.lis, ...(view.friends ?? [])]}
          videos={videosOn(view.world)}
          endPicture={endPicture}
          onSave={(lines) => reader.editLines(editing, lines)}
          onClose={() => {
            setDialog(editing.back ? "log" : null);
            setEditing(null);
          }}
        />
      ) : null}
      {dialog && typeof dialog === "object" ? (
        <BackgroundPicker
          place={dialog.background}
          onChoose={(url) => reader.chooseBackground(dialog.background, url)}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === "ease" ? (
        <EaseOffDialog
          onEaseOff={reader.easeOff}
          onVeil={reader.veil}
          videos={videosOn(view.world)}
          endPicture={endPicture}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === "own" && pending?.kind === "big" ? (
        <OwnAnswerDialog
          draft={ownAnswer}
          onDraft={(next) => setOwnDraft({ ...next, at: ownAt })}
          busy={reader.choosing === pending.id}
          error={reader.choiceError}
          riddle={pending.id === RIDDLE_CHOICE ? beat?.riddle?.question : undefined}
          onSend={(selection) =>
            void reader.choose(pending, { id: OWN_OPTION, text: "", selection, segments: [] }).then((chosen) => {
              if (!chosen) return;
              setDialog(null);
              setOwnDraft({ at: "", kind: "dialogue", text: "" });
            })
          }
          onClose={() => setDialog(null)}
        />
      ) : null}
      {reader.askQuestions ? (
        <QuestionsDialog questions={reader.questions} onAnswer={reader.answerQuestions} onLeave={onExit} />
      ) : null}
      {reader.review ? (
        <PromptReviewDialog
          subject={
            reader.review.target.kind === "place"
              ? reader.review.target.place
              : reader.review.target.kind === "side"
                ? reader.review.target.name
                : t("ui.otomeForge.reader.cgQuiet")
          }
          initial={reader.review.initial}
          {...(reader.review.target.kind === "cg" && canFilm && reader.cg?.film
            ? { images: endPicture ? 2 : 1, video: true }
            : {})}
          busy={reader.review.busy}
          error={reader.review.error}
          onSend={reader.sendReview}
          onSkip={reader.skipReview}
        />
      ) : null}
    </div>
  );
}

/** #2046: the name of the love interest each option of a side-with choice backs. */
function sideWithNames(backs: Record<string, LiId>, view: RunView): Record<string, string> {
  return Object.fromEntries(
    Object.entries(backs).flatMap(([option, id]) => {
      const name = view.lis.find((li) => li.id === id)?.name;
      return name ? [[option, name]] : [];
    }),
  );
}

/** "+30 affection with Kai" or "−10 affection with Sol": what a side-with pick moved, in his colour (#2046). */
function AffectionToast({ li, amount }: { li: RunLiView | undefined; amount: number }) {
  const { t } = useTranslation();
  if (!li) return null;
  const Icon = amount > 0 ? Heart : HeartCrack;
  return (
    <p className="of-toast of-toast--affection" style={{ "--of-li-accent": accentOf(li) } as CSSProperties}>
      <Icon size={15} strokeWidth={2} aria-hidden="true" />
      {t(amount > 0 ? "ui.otomeForge.reader.affectionGained" : "ui.otomeForge.reader.affectionLost", {
        name: li.name,
        amount: Math.abs(amount),
      })}
    </p>
  );
}

interface BottomPanelProps {
  reader: ReaderState;
  view: RunView;
  text: string;
  voice: Voice | null;
  aftermath: boolean;
  nextRef: RefObject<HTMLButtonElement | null>;
  choiceRef: RefObject<HTMLButtonElement | null>;
  firstChoice: ReturnType<typeof canonOption>;
  levelsBefore: LevelsBefore;
  /** The love interest a Confrontation faces (its opponent, as the server set it). */
  facing: RunView["lis"][number] | null;
  /** A story CG's pan or film hides the box: its line waits to type until that ends (#2051). */
  covered: boolean;
  /** #3169: the player waits for the film on this line, so nothing goes on. */
  held: boolean;
  /** Goes on (ends a CG's pan first). */
  onAdvance: () => void;
  onExit: () => void;
  exitLabel?: string;
  onHome: () => void;
  /** The screen that opened the reader shows the ending itself. */
  ownEnding: boolean;
  onEaseOff: () => void;
  /** #2146: opens Write your own… for a closing decision. */
  onOwnAnswer: () => void;
}

/** The bottom third: the dialogue box and its choices, or the panel that stands in for them. */
function BottomPanel(props: BottomPanelProps) {
  const { t } = useTranslation();
  const { reader, view } = props;
  const { load, current, beat } = reader;
  const chapter = reader.detail?.chapter ?? null;
  const heldBy = view.lis.find((li) => li.id === reader.heldBy) ?? null;
  const holdText = heldBy ? t("ui.otomeForge.reader.ruptureHold", { name: heldBy.name }) : "";

  if (reader.chapterQuery.isError && !chapter) {
    return (
      <section className="of-reader-panel of-glass of-glass--strong" role="alert">
        <p className="of-body">{reader.chapterQuery.error ? t("ui.otomeForge.reader.chapterFailed") : ""}</p>
        <div className="of-inline-actions">
          <button type="button" className="of-button of-button--quiet of-glass of-button--small" onClick={props.onExit}>
            {props.exitLabel ?? t("ui.otomeForge.reader.toStory")}
          </button>
          <button
            type="button"
            className="of-button of-button--primary of-button--small"
            onClick={() => void reader.chapterQuery.refetch()}
          >
            <RotateCcw size={15} strokeWidth={2} aria-hidden="true" />
            {t("ui.otomeForge.common.retry")}
          </button>
        </div>
      </section>
    );
  }
  if (reader.finished && chapter && props.ownEnding) return null;
  if (reader.finished && chapter) {
    return (
      <ChapterEnd
        title={chapterTitle(t, chapter, [...view.lis, ...(view.friends ?? [])])}
        prologue={chapter.kind === "prologue"}
        grants={reader.chapterGrants}
        arcNews={reader.arcNews}
        view={view}
        levelsBefore={props.levelsBefore}
        onStory={props.onExit}
        storyLabel={props.exitLabel}
        onHome={props.onHome}
      />
    );
  }
  if (reader.askTags) {
    return <ContentTagsCard tags={reader.tags} onBegin={reader.beginChapter} onLeave={props.onExit} />;
  }
  // #2503: Before this chapter is open over the stage; nothing is written until it is answered.
  if (reader.askQuestions) return null;
  if (reader.showOutcome && reader.outcomeKind) {
    return <ConfrontationEnd outcome={reader.outcomeKind} li={props.facing} onGoOn={props.onAdvance} />;
  }
  // A scene that never opened (it failed, or was stopped) and is held by a rupture: its only way on is the story.
  if (heldBy && (load?.status === "failed" || load?.status === "stopped")) {
    return (
      <section className="of-reader-panel of-glass of-glass--strong" role="alert">
        <p className="of-body">{holdText}</p>
        <div className="of-inline-actions">
          <button
            type="button"
            className="of-button of-button--primary of-button--small"
            onClick={props.onExit}
            data-autofocus=""
          >
            <BookHeart size={15} strokeWidth={2} aria-hidden="true" />
            {t("ui.otomeForge.reader.toStory")}
          </button>
        </div>
      </section>
    );
  }
  if (load?.status === "failed") {
    return (
      <DeclinedPanel error={load.error} run={view} job="narration" onRetry={reader.retry} onEaseOff={props.onEaseOff} />
    );
  }
  if (load?.status === "stopped") {
    return (
      <section className="of-reader-panel of-glass of-glass--strong" role="status">
        <p className="of-body">{t("ui.otomeForge.reader.stopped")}</p>
        <div className="of-inline-actions">
          <button
            type="button"
            className="of-button of-button--quiet of-glass of-button--small"
            onClick={props.onEaseOff}
          >
            <Feather size={15} strokeWidth={2} aria-hidden="true" />
            {t("ui.otomeForge.reader.easeOff")}
          </button>
          <button
            type="button"
            className="of-button of-button--primary of-button--small"
            onClick={reader.retry}
            data-autofocus=""
          >
            <RotateCcw size={15} strokeWidth={2} aria-hidden="true" />
            {t("ui.otomeForge.common.retry")}
          </button>
        </div>
      </section>
    );
  }
  if (reader.preparingBackground) {
    return (
      <section className="of-reader-panel of-writing of-glass of-glass--strong" role="status">
        <span className="of-quill" aria-hidden="true">
          <Images size={22} strokeWidth={1.7} />
        </span>
        <p className="of-section-title">{t("ui.otomeForge.reader.preparingBackground")}</p>
        <button
          type="button"
          className="of-button of-button--quiet of-glass of-button--small"
          onClick={reader.continueWithoutBackground}
          data-autofocus=""
        >
          {t("ui.otomeForge.reader.continueWithoutBackground")}
        </button>
      </section>
    );
  }
  if (!beat || !current || !props.voice || load?.status !== "ready") {
    const writing = load?.status === "loading" && load.writing;
    // Who said what? comes after the panel, so focus that falls back into the reader lands on Cancel, never on the
    // game; the game goes the moment the scene is ready.
    return (
      <>
        <section className="of-reader-panel of-writing of-glass of-glass--strong" role="status">
          <span className="of-quill" aria-hidden="true">
            <Feather size={22} strokeWidth={1.7} />
          </span>
          <p className="of-section-title">
            {writing ? t("ui.otomeForge.reader.writing") : t("ui.otomeForge.reader.opening")}
          </p>
          {writing ? (
            <>
              <p className="of-hint">{t("ui.otomeForge.reader.writingHint")}</p>
              <p className="of-hint">{t("ui.otomeForge.reader.writingLeave")}</p>
              <div className="of-inline-actions">
                <button
                  type="button"
                  className="of-button of-button--quiet of-glass"
                  onClick={() => void reader.cancel()}
                >
                  <X size={16} strokeWidth={2} aria-hidden="true" />
                  {t("ui.otomeForge.reader.cancel")}
                </button>
                {/* #3107: the same way out as Back at the top, which was easy to miss: the server goes on writing. */}
                <button type="button" className="of-button of-button--quiet of-glass" onClick={props.onExit}>
                  {props.exitLabel ?? t("ui.otomeForge.reader.toStory")}
                </button>
              </div>
            </>
          ) : null}
        </section>
        {writing ? <WhoSaidWhat runKey={view.runKey} lis={view.lis} /> : null}
      </>
    );
  }

  const pending = reader.pendingChoice;
  return (
    <>
      {heldBy || reader.notice ? (
        <p className="of-notice of-notice--error of-reader-notice" role="alert">
          <span>{heldBy ? holdText : reader.notice}</span>
          {/* A rupture's hold stays until the scene can go on: its one way on is the story, to make it right. */}
          <button
            type="button"
            className="of-button of-button--text of-button--small"
            onClick={(event) => {
              event.stopPropagation();
              if (heldBy) props.onExit();
              else reader.clearNotice();
            }}
          >
            {heldBy ? t("ui.otomeForge.reader.toStory") : t("ui.otomeForge.reader.dismiss")}
          </button>
        </p>
      ) : null}
      {pending && reader.typed && reader.confrontation ? (
        <StancePills
          ref={props.choiceRef}
          choice={pending}
          li={props.facing}
          busy={reader.choosing === pending.id}
          error={reader.choiceError}
          onChoose={(option) => void reader.choose(pending, option)}
        />
      ) : pending && reader.typed ? (
        <ChoicePills
          ref={props.choiceRef}
          choice={pending}
          firstChoice={props.firstChoice}
          busy={reader.choosing === pending.id}
          error={reader.choiceError}
          backs={beat.sideWith?.choice === pending.id ? sideWithNames(beat.sideWith.backs, view) : undefined}
          onChoose={(option) => void reader.choose(pending, option)}
          onOwn={props.onOwnAnswer}
        />
      ) : null}
      <div className="of-dialogue-wrap" onClick={props.onAdvance}>
        <DialogueBox
          ref={props.nextRef}
          voice={props.voice}
          protagonist={view.player.name}
          text={props.text}
          lineKey={reader.lineKey}
          instant={reader.instant}
          finishToken={reader.finishToken}
          paused={props.covered}
          onTyped={reader.markTyped}
          aftermath={props.aftermath}
          canAdvance={!((pending || props.held) && reader.typed)}
          onAdvance={props.onAdvance}
        />
      </div>
    </>
  );
}

/** Each love interest's level and prestige when the chapter opened. */
type LevelsBefore = ReadonlyMap<string, Pick<RunLiView, "level" | "prestige">>;

interface ChapterEndProps {
  title: string;
  /** The prologue ends as itself, not as a chapter. */
  prologue?: boolean;
  grants: Grant[];
  arcNews: ReaderState["arcNews"];
  view: RunView;
  levelsBefore: LevelsBefore;
  onStory: () => void;
  storyLabel?: string;
  onHome: () => void;
}

/** The chapter's end: what it earned (Starlight, each love interest's affection, a level that rose). */
function ChapterEnd({
  title,
  prologue = false,
  grants,
  arcNews,
  view,
  levelsBefore,
  onStory,
  storyLabel,
  onHome,
}: ChapterEndProps) {
  const { t } = useTranslation();
  const { locale } = useOtomeProps().localization;
  const { starlight, affection } = sumGrants(grants);
  const raised = arcNews.stageUp ? view.lis.find((li) => li.id === arcNews.stageUp?.li) : undefined;
  const mended = arcNews.repaired ? view.lis.find((li) => li.id === arcNews.repaired) : undefined;
  const told = arcNews.hisSide ? view.lis.find((li) => li.id === arcNews.hisSide) : undefined;
  const number = (value: number) => new Intl.NumberFormat(locale).format(value);
  return (
    <section className="of-reader-panel of-chapter-end of-glass of-glass--strong" aria-labelledby="of-chapter-end">
      <span className="of-chapter-end-mark" aria-hidden="true">
        <Sparkles size={22} strokeWidth={1.6} />
      </span>
      <h2 id="of-chapter-end" className="of-chapter-end-title" tabIndex={-1} data-autofocus="">
        {prologue ? t("ui.otomeForge.reader.prologueDone") : t("ui.otomeForge.reader.chapterDone")}
      </h2>
      {title ? <p className="of-subtitle">{title}</p> : null}
      {raised && arcNews.stageUp ? (
        <p className="of-arc-news" style={{ "--of-li-accent": accentOf(raised) } as CSSProperties}>
          <KeyRound size={16} strokeWidth={2} aria-hidden="true" />
          <span>
            {t("ui.otomeForge.arcs.stageUp", {
              name: raised.name,
              stage: arcNews.stageUp.stage,
              stageName: t(stageNameKey(arcNews.stageUp.stage)),
            })}
          </span>
        </p>
      ) : null}
      {mended ? (
        <p className="of-arc-news" style={{ "--of-li-accent": accentOf(mended) } as CSSProperties}>
          <HeartHandshake size={16} strokeWidth={2} aria-hidden="true" />
          <span>{t("ui.otomeForge.arcs.repaired", { name: mended.name })}</span>
        </p>
      ) : null}
      {/* #2155: a big moment's side, told from the love interest's point of view, now waits in Routes. */}
      {told ? (
        <p className="of-arc-news" style={{ "--of-li-accent": accentOf(told) } as CSSProperties}>
          <Eye size={16} strokeWidth={2} aria-hidden="true" />
          <span>{t("ui.otomeForge.arcs.sideUnlocked", { name: told.name })}</span>
        </p>
      ) : null}
      {starlight || affection.length ? (
        <ul className="of-grants" tabIndex={0} aria-label={t("ui.otomeForge.reader.grants")}>
          {starlight ? (
            <li className="of-grant of-grant--starlight">
              <Sparkle size={16} strokeWidth={1.6} fill="currentColor" aria-hidden="true" />
              <span>{t("ui.otomeForge.reader.grantStarlight", { amount: number(starlight) })}</span>
            </li>
          ) : null}
          {affection.map(({ li: id, amount }) => {
            const li = view.lis.find((item) => item.id === id);
            // #2458: a friend who spoke in the chapter, with the friendship's stars.
            const friend = li ? undefined : view.friends?.find((item) => item.id === id);
            if (friend) {
              const rose = friend.level > (levelsBefore.get(friend.id)?.level ?? friend.level);
              return (
                <li
                  key={id}
                  className="of-grant"
                  style={{ "--of-li-accent": accentOf(friend) } as CSSProperties}
                  data-rose={rose}
                >
                  <Avatar name={friend.name} url={friend.portrait} accent={accentOf(friend)} size={30} />
                  <span>
                    {t("ui.otomeForge.reader.grantFriendship", { name: friend.name, amount: number(amount) })}
                  </span>
                  <span className="of-badge of-badge--soft">
                    {rose
                      ? t("ui.otomeForge.friends.rankUp", { level: friend.level })
                      : t("ui.otomeForge.friends.rank", { level: friend.level, max: FRIEND_MAX_LEVEL })}
                  </span>
                </li>
              );
            }
            if (!li) return null;
            const before = levelsBefore.get(li.id);
            const rose = li.level > (before?.level ?? li.level);
            // #2025: past level 10, three prestige points unlock an extra story with them.
            const unlocked = (li.prestige?.unlocked ?? 0) > (before ? (before.prestige?.unlocked ?? 0) : Infinity);
            return (
              <li
                key={id}
                className="of-grant"
                style={{ "--of-li-accent": accentOf(li) } as CSSProperties}
                data-rose={rose || unlocked}
              >
                <Avatar name={li.name} url={li.portrait} accent={accentOf(li)} size={30} />
                <span>{t("ui.otomeForge.reader.grantAffection", { name: li.name, amount: number(amount) })}</span>
                <span className="of-badge of-badge--soft">
                  {unlocked
                    ? t("ui.otomeForge.reader.prestigeUnlocked")
                    : rose
                      ? t("ui.otomeForge.reader.levelUp", { level: li.level })
                      : t("ui.otomeForge.story.level", { level: li.level })}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="of-hint">
          {prologue ? t("ui.otomeForge.reader.prologueDoneQuiet") : t("ui.otomeForge.reader.chapterDoneQuiet")}
        </p>
      )}
      <div className="of-inline-actions">
        <button type="button" className="of-button of-button--quiet of-glass of-button--small" onClick={onHome}>
          <House size={15} strokeWidth={2} aria-hidden="true" />
          {t("ui.otomeForge.common.screenHome")}
        </button>
        <button type="button" className="of-button of-button--primary of-button--small" onClick={onStory}>
          <BookHeart size={15} strokeWidth={2} aria-hidden="true" />
          {storyLabel ?? t("ui.otomeForge.reader.toStory")}
        </button>
      </div>
    </section>
  );
}

/** The painted place behind the scene: a new picture decodes, then crossfades over the last one. */
function PlaceBackdrop({
  id,
  url,
  onSettled,
  onArtStatus,
}: {
  id: string;
  url: string | null;
  onSettled: (id: string, url: string) => void;
  /** Whether the picture decoded (the reader shows the place's description in place of one that failed). */
  onArtStatus: (url: string, loaded: boolean) => void;
}) {
  const [layers, setLayers] = useState<{ a: string; b: string; front: "a" | "b" | null }>({
    a: "",
    b: "",
    front: null,
  });
  useEffect(() => {
    if (!url) {
      setLayers((current) => (current.front ? { ...current, front: null } : current));
      return;
    }
    let live = true;
    const image = new Image();
    image.src = url;
    image
      .decode()
      .then(() => {
        if (!live) return;
        onArtStatus(url, true);
        setLayers((current) => {
          if (current.front && current[current.front] === url) return current;
          const back = current.front === "a" ? "b" : "a";
          return { ...current, [back]: url, front: back };
        });
      })
      .catch(() => {
        if (!live) return;
        onArtStatus(url, false);
        setLayers((current) => (current.front ? { ...current, front: null } : current));
      })
      .finally(() => {
        if (live) onSettled(id, url);
      });
    return () => {
      live = false;
    };
  }, [id, onArtStatus, onSettled, url]);
  return (
    <>
      {(["a", "b"] as const).map((layer) =>
        layers[layer] ? (
          <div
            key={layer}
            className="of-place"
            data-on={layers.front === layer}
            style={{ backgroundImage: `url(${JSON.stringify(layers[layer])})` }}
          />
        ) : null,
      )}
    </>
  );
}
