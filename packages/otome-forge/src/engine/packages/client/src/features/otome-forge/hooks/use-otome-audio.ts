// Otome Hearth: music, voices and sound cues, through the Engine's own player (`services.audio.createPlayer()`) and
// voice service (`services.tts.ttsService`), as Gacha Forge's audio client does it.
// - Music: the cue's generated track when this story has one, otherwise a stock track from the Engine's library (#2636:
//   lib/audio.ts stockMusic goes through every track that fits the cue, and changes track when the cue does). With
//   "Generate music" on, a cue without a track is made once on the audio connection: Otome's brief (POST
//   .../audio/brief), then POST /api/audio/generate (with debugMode, so the Engine logs the prompt), then the track is
//   recorded on the story (POST .../audio/track). A track the Engine already filed under the story's key (a record that
//   failed last time) is reused, never paid for twice. A failed generation is tried again by itself, silently, about 30
//   seconds and then about 2 minutes later (MUSIC_RETRY_MS: at once when its cue is still held, otherwise the next time
//   it plays); stock music plays meanwhile. Only when the last try fails does the reader say so, with Try again
//   (retryMusic: a fresh round for the music held now). A new music source starts all of that clean. Nothing is
//   generated while generation is off, muted or silent as saved: Settings → Audio's unsaved preview of Mute and the
//   volumes changes only what is heard. A chapter's theme is held with its chapter: its saved track plays wherever it is
//   held (the reader, the Album's Soundtrack), never a chosen music folder in its place, and a new one is made only
//   while chapter themes are on. Home's music is the Album → Soundtrack row the player chose for it (a mood, or
//   a chapter's saved theme), Home's own otherwise.
// - Voices: the kit's voice picking over the Engine's TTS settings (explicit assignments win, and anyone outside the
//   cast takes the voice assigned to their name, lib/audio.ts lineVoice; the protagonist uses the voice the player
//   picked in Your cast (#3137), else her persona's voice, else the one assigned to her name, or stays silent; love
//   interests and, with "voice everyone else", anyone else
//   get the Engine's pool voice for their gender). Narration and thoughts are never voiced. Each line has a cache key, so a replay from the
//   backlog plays the saved clip; a comfort line (the Rough day's) is voiced with none, so it never lands in the
//   Engine's audio cache. A scene's lines after the one on screen are made ahead, one at a time (prepare,
//   on an Engine with capability API 1.835's prepareAudio), so each plays as its text starts; on an older Engine a
//   line is voiced as it appears, and after one fails the lines after it wait for the next line (lib/audio.ts
//   VoicePrep). Tarot Night, Read Him and Read Me make the lines still to come ahead the same way.
// - Sound cues (#2585): a narration line written with Sound cues on carries its sound's words (Segment.sound), and the
//   reader plays it as the line appears (playSound), through the player at the effects volume. The Engine makes the
//   clip (POST /api/audio/generate, kind "sfx", the cue's words as the prompt, with debugMode), on the story's audio
//   connection when it has sound effects turned on, otherwise on the Engine's default Music & Sound Effects connection
//   (GET /api/audio/config, kept a minute); with neither, the player is told once and the scene goes on. A sound is
//   asked for once in a visit, whoever asks (the Engine keeps each clip, so the same words are never paid for twice),
//   and the sounds of the lines still to come are made ahead, one at a time (prepare, a second lib/audio.ts VoicePrep,
//   which needs no Engine capability). One that failed is not asked for again, the player is told once, and the sounds
//   still waiting are let go until the next line hands them over. Sound cues, or the connection, changing as saved
//   starts all of that again. Voices are not needed. Nothing is made while Sound cues are off, muted or silent as
//   saved; the reader's quick mute and Settings → Audio's unsaved preview change only what is heard, and no new sound
//   is asked for while nothing would be heard.
// - One controller per story. <OtomeAudioProvider> makes it; a provider inside another one adds nothing, so OtomeForgeView
//   can hold one for every screen and the reader still works on its own. A screen claims its music cue with
//   useMusicCue; the newest claim wins, and the provider's own cue plays when none is held.
import {
  Fragment,
  createContext,
  createElement,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { forgeSoundtrackContextKey } from "@forge-kit/audio-settings.mjs";
import { chapterMusicCue, musicAssetsInFolder, normalizeOtomeAudio } from "../shared/audio";
import { host } from "marinara:host";
import { isRecord } from "@helper-kit/readers";
import { api } from "../../../lib/api-client";
import { ttsService, ttsUnavailableReason } from "../../../lib/tts-service";
import { useOtomeApi } from "../api";
import {
  ENGINE_MUSIC_CUE,
  MUSIC_LENGTH_MS,
  MUSIC_SCOPE,
  lineSpeaker,
  lineVoice,
  lineVoiceRequest,
  runIdOf,
  soundKey,
  soundsOn,
  stockMusic,
  VoicePrep,
  worldTracks,
  wouldPlaySound,
  wouldVoice,
  type EngineMusicCue,
  type LineSpeaker,
  type PrepLine,
} from "../lib/audio";
import { useOtomeProps } from "../props";
import type {
  AudioSettings,
  Player,
  RunFriendView,
  RunLiView,
  RunView,
  Segment,
  SoundtrackTrack,
} from "../shared/api-types";
import { MUSIC_MOODS, type MusicMood } from "../shared/faces";
import { patchRun } from "./use-run";

// The Engine's audio service, as Otome reads it (lib/audio-service.ts, capability API 1.381)

type AssetMap = Record<string, { path: string }>;
interface AssetManifest {
  assets: AssetMap;
}
interface HostPlayer {
  unlock(): void;
  playMusic(tag: string, assets?: AssetMap | null): void;
  stopMusic(immediate?: boolean): void;
  playSfx(tag: string, assets?: AssetMap | null): void;
  setVolumes(volumes: { music: number; sfx: number }): void;
  setMuted(muted: boolean): void;
  dispose(): void;
}
interface HostAudio {
  createPlayer(): HostPlayer;
  getAssetManifest(): Promise<AssetManifest>;
  selectDefaultMusic(
    cue: EngineMusicCue,
    manifest: AssetManifest,
    options?: { currentTag?: string | null },
  ): string | null;
}

type PrepareAudio = (text: string, options: object) => Promise<void>;
/** Capability API 1.835: the Engine makes a voice clip ahead without playing it; older Engines leave it out. */
const prepareAudio: PrepareAudio | null = (() => {
  const method = (ttsService as { prepareAudio?: unknown }).prepareAudio;
  return typeof method === "function" ? (method as PrepareAudio).bind(ttsService) : null;
})();

/** The Engine's audio service, or null on an Engine without it (the game then plays silently). */
function hostAudio(): HostAudio | null {
  const services = (host as Record<string, unknown>).services;
  const audio = isRecord(services) ? services.audio : undefined;
  return isRecord(audio) &&
    typeof audio.createPlayer === "function" &&
    typeof audio.getAssetManifest === "function" &&
    typeof audio.selectDefaultMusic === "function"
    ? (audio as unknown as HostAudio)
    : null;
}

/** GET /api/audio/config: whether the audio connection can make music and (#2585) sound effects. */
interface AudioReadiness {
  connectionId: string | null;
  configured: boolean;
  music: boolean;
  /** #2585: an older Engine leaves it out; anything but true means it cannot. */
  soundEffects?: boolean;
}

/** #2585: a generated sound effect as the Engine files it (POST /api/audio/generate). */
interface SoundClip {
  tag: string;
  path: string;
}

/** A readiness check or voice list is kept this long, then read again. */
const PROBE_MS = 60_000;
const TTS_CONFIG_MS = 30_000;
/** A failed track is tried again after each of these waits; when the try after the last one fails, the reader says so. */
const MUSIC_RETRY_MS = [30_000, 120_000];

export type SpeakOutcome = "spoken" | "silent" | "failed" | "stopped";
export type AudioNoticeKind =
  | "musicFailed"
  | "chapterMusicFailed"
  | "chapterMusicUnavailable"
  | "musicFolderUnavailable"
  | "voiceFailed"
  | "soundFailed"
  | "soundUnavailable";

interface AudioSnapshot {
  /** The newest notice; `id` changes with each one. */
  notice: { id: number; kind: AudioNoticeKind } | null;
  /** The ref of the line being voiced, or null. */
  speaking: string | null;
  /**
   * Changes with the voice settings and (#2585) the sound settings, so a screen asks wouldSpeak, reads Sound cues
   * (audioSettings) and hands its lines over (prepare) again (the provider applies them after its children).
   */
  settings: number;
}

interface ControllerDeps {
  post: ReturnType<typeof useOtomeApi>["post"];
  debugMode: boolean;
  lis: readonly RunLiView[];
  /** #2458: her friends, voiced as the love interests are; absent before a run view lists them. */
  friends?: readonly RunFriendView[];
  player: Pick<Player, "name" | "personaId" | "ttsVoice">;
  onTracks: (tracks: SoundtrackTrack[]) => void;
}

/** A screen's music: a cue, null for silence, or undefined for no opinion (the cue beneath it plays on). */
interface ChapterCue {
  chapterKey: string;
  mood: MusicMood;
  track?: SoundtrackTrack;
}
type HeldCue = MusicMood | ChapterCue | null | undefined;

interface CueClaim {
  set(cue: HeldCue): void;
  release(): void;
}

export class OtomeAudioController {
  readonly runKey: string;
  private readonly audio = hostAudio();
  private readonly player: HostPlayer | null;
  private manifest: Promise<AssetManifest | null>;
  private unavailableMusicFolder = "";
  private deps: ControllerDeps | null = null;
  private settings: AudioSettings = normalizeOtomeAudio({});
  /**
   * The story's saved settings: only these start or stop music generation and (#2585) the making of sound cues
   * (`settings` may be a preview).
   */
  private saved: AudioSettings = this.settings;
  private tracks: SoundtrackTrack[] = [];
  /** Tracks made in this visit: the manifest read at the start does not list them. */
  private readonly fresh = new Set<string>();
  private baseCue: MusicMood | null = null;
  private claims: Array<{ id: number; cue: HeldCue }> = [];
  private claimId = 0;
  private currentCue: string | null = null;
  /** #2636: the cue the music playing was picked for; played again, a fitting stock track stays. */
  private pickedCue: string | null = null;
  private readonly chapterTracks = new Map<string, SoundtrackTrack>();
  private readonly unavailableChapterTracks = new Set<string>();
  private currentTag: string | null = null;
  /** #2636: the tracks played in this visit, the newest first (stockMusic goes through the ones played longest ago). */
  private played: string[] = [];
  /** #3169: 1 at the music's set volume, 0 while an animated scene plays with its own sound. */
  private musicLevel = 1;
  private musicFade: number | null = null;
  private revision = 0;
  private readiness: { at: number; connection: string; promise: Promise<AudioReadiness | null> } | null = null;
  private probedConnection = "";
  private readonly pending = new Map<string, Promise<SoundtrackTrack | null>>();
  /** `${connection}:${cue}` that failed: not generated again until its retry is due or the music settings change. */
  private readonly failed = new Set<string>();
  /**
   * By the same id: the track's cue, its failures in this round of tries, and the retry waiting to lift its failure.
   * A track made ends its round.
   */
  private readonly retries = new Map<
    string,
    { cue: string; failures: number; timer?: ReturnType<typeof setTimeout> }
  >();
  private readonly requests = new Set<AbortController>();
  private ttsConfig: { at: number; promise: Promise<unknown> } | null = null;
  private readonly voiceLists = new Map<string, Promise<string[]>>();
  private voiceAbort: AbortController | null = null;
  private voiceIndex = 0;
  private readonly voicePrep = prepareAudio
    ? new VoicePrep(
        (line) => this.prepareLine(line, prepareAudio),
        (line) => `${this.settings.emotionCues ? "cues" : "plain"}:${line.ref}`,
      )
    : null;
  /** #2585: which connection makes sounds ("" for none), for the saved one; its own cache, apart from the music probe's. */
  private soundProbe: { at: number; chosen: string; promise: Promise<string> } | null = null;
  /**
   * #2585: `${connection}:${soundKey}` → the sound's clip, asked for once in this visit. One that resolved to null
   * failed: it is never asked for again until the sound settings change.
   */
  private readonly soundClips = new Map<string, Promise<SoundClip | null>>();
  private readonly soundRequests = new Set<AbortController>();
  /** #2585: the sound notices already shown; each shows once until the sound settings change. */
  private readonly soundNotices = new Set<AudioNoticeKind>();
  /** #2585: makes a scene's sounds ahead. It needs no prepareAudio: the Engine's audio route makes them. */
  private readonly soundPrep = new VoicePrep(
    (line) => this.soundClip(line.segment).then(() => undefined),
    (line) => soundKey(line.segment.sound ?? ""),
    "make a sound",
  );
  private disposed = false;
  private snapshot: AudioSnapshot = { notice: null, speaking: null, settings: 0 };
  private noticeId = 0;
  private readonly listeners = new Set<() => void>();

  constructor(runKey: string) {
    this.runKey = runKey;
    this.player = this.audio?.createPlayer() ?? null;
    // A manifest that cannot be read (or reads oddly) is no manifest: stock music is then simply not played.
    this.manifest = this.readManifest();
  }

  private readManifest(): Promise<AssetManifest | null> {
    return this.audio
      ? this.audio
          .getAssetManifest()
          .then((manifest) => (isRecord(manifest) && isRecord(manifest.assets) ? manifest : null))
          .catch(() => null)
      : Promise.resolve(null);
  }

  // State for React

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = () => this.snapshot;

  private update(change: Partial<AudioSnapshot>) {
    this.snapshot = { ...this.snapshot, ...change };
    for (const listener of this.listeners) listener();
  }

  private notify(kind: AudioNoticeKind) {
    if (!this.disposed) this.update({ notice: { id: (this.noticeId += 1), kind } });
  }

  // Settings

  setDeps(deps: ControllerDeps) {
    if (
      this.deps &&
      (deps.player.ttsVoice !== this.deps.player.ttsVoice ||
        deps.lis.some((li) => this.deps?.lis.find((before) => before.id === li.id)?.cardId !== li.cardId))
    ) {
      this.ttsConfig = null;
    }
    this.deps = deps;
  }

  get audioSettings(): AudioSettings {
    return this.settings;
  }

  /** The reader's quick mute shares Settings → Audio's live preview, without changing saved generation settings. */
  setMuted(muted: boolean) {
    this.configure({ ...this.settings, muted }, this.saved);
  }

  /** `next` plays now; `saved` is the story's (Settings → Audio passes both while it previews Mute and the volumes). */
  configure(next: AudioSettings, saved: AudioSettings = next) {
    const previous = this.settings;
    const before = this.saved;
    this.settings = next;
    this.saved = saved;
    const source =
      before.generate !== saved.generate ||
      before.chapterThemes !== saved.chapterThemes ||
      before.musicFolder !== saved.musicFolder ||
      before.audioConnectionId !== saved.audioConnectionId;
    if (before.musicFolder !== saved.musicFolder) {
      this.unavailableMusicFolder = "";
    }
    if (source) {
      // A new source starts clean: what failed on the old one may work now, with a full round of tries.
      this.abortGeneration();
      this.failed.clear();
      this.clearRetries();
      this.readiness = null;
      this.probedConnection = "";
    }
    if (!this.canGenerate()) this.abortGeneration();
    // #2585: Sound cues or their connection changing as saved starts sounds clean too, apart from the music above.
    const soundSource = before.soundCues !== saved.soundCues || before.audioConnectionId !== saved.audioConnectionId;
    if (soundSource) {
      this.abortSounds();
      this.soundClips.clear();
      this.soundNotices.clear();
      this.soundProbe = null;
    }
    if (!soundsOn(saved)) this.abortSounds();
    this.applyVolumes();
    this.player?.setMuted(next.muted);
    if (next.muted || !next.tts || next.dialogueVolume <= 0) this.stopVoice();
    else if (ttsService.getActiveId()?.startsWith(this.voicePrefix)) {
      ttsService.setCurrentPlaybackVolume(next.dialogueVolume, next.muted);
    }
    // A save that opens or closes generation plays the cue again (a preview only changes the levels it plays at).
    if (source || before.muted !== saved.muted || before.musicVolume <= 0 !== saved.musicVolume <= 0) {
      void this.applyCue(true);
    } else if (before.homeCue !== saved.homeCue || before.homeTrack?.tag !== saved.homeTrack?.tag) {
      void this.applyCue();
    }
    const voices = (value: AudioSettings) =>
      [value.tts, value.otherVoices, value.muted, value.dialogueVolume > 0].join();
    const voiced = voices(previous) !== voices(next);
    if (voiced) this.voicePrep?.reset();
    // #2585: sounds are made on the saved settings and heard on the live ones; either changing asks the screens again.
    const sounds = (value: AudioSettings) => [value.soundCues, value.muted, value.sfxVolume > 0].join();
    const sounded = soundSource || sounds(before) !== sounds(saved);
    if (sounded) this.soundPrep.reset();
    if (voiced || sounded || sounds(previous) !== sounds(next)) this.update({ settings: this.snapshot.settings + 1 });
  }

  private applyVolumes() {
    const { musicVolume, sfxVolume } = this.settings;
    this.player?.setVolumes({ music: musicVolume * this.musicLevel, sfx: sfxVolume });
  }

  /** #3169: the music fades out for an animated scene's own sound, and back in on the track it was on. */
  hushMusic(hushed: boolean) {
    if (this.musicFade !== null) window.clearInterval(this.musicFade);
    const target = hushed ? 0 : 1;
    this.musicFade = window.setInterval(() => {
      const left = target - this.musicLevel;
      this.musicLevel = Math.abs(left) <= 0.1 ? target : this.musicLevel + Math.sign(left) * 0.1;
      this.applyVolumes();
      if (this.musicLevel !== target || this.musicFade === null) return;
      window.clearInterval(this.musicFade);
      this.musicFade = null;
    }, 50);
  }

  /** The story's recorded tracks (a refetched view); tracks made in this visit stay until the record lists them. */
  setTracks(tracks: SoundtrackTrack[]) {
    const known = new Set(this.tracks.map((track) => track.tag));
    const listed = new Set(tracks.map((track) => track.tag));
    const added = tracks.some((track) => !known.has(track.tag));
    this.tracks = [...tracks, ...this.tracks.filter((track) => this.fresh.has(track.tag) && !listed.has(track.tag))];
    if (added) void this.applyCue(true);
  }

  // Music

  setBaseCue(cue: MusicMood | null) {
    this.baseCue = cue;
    void this.applyCue();
  }

  /** Holds a cue while a screen shows; the newest hold wins. */
  claim(cue: HeldCue): CueClaim {
    const id = (this.claimId += 1);
    this.claims.push({ id, cue });
    void this.applyCue();
    return {
      set: (next) => {
        const held = this.claims.find((item) => item.id === id);
        if (!held || held.cue === next) return;
        held.cue = next;
        void this.applyCue();
      },
      release: () => {
        this.claims = this.claims.filter((item) => item.id !== id);
        void this.applyCue();
      },
    };
  }

  private effectiveCue(): Exclude<HeldCue, undefined> {
    for (let index = this.claims.length - 1; index >= 0; index -= 1) {
      const held = this.claims[index]!.cue;
      if (held !== undefined) return held;
    }
    if (this.baseCue !== "home") return this.baseCue;
    // The Album → Soundtrack row chosen for Home, as the Album plays it.
    const { homeCue, homeTrack } = this.saved;
    if (homeTrack) return { chapterKey: homeCue.slice(chapterMusicCue("").length), mood: "home", track: homeTrack };
    return (MUSIC_MOODS as readonly string[]).includes(homeCue) ? (homeCue as MusicMood) : "home";
  }

  /** A stock sound from the Engine's library (`sfx:ui:<name>`) at the effects volume; silent while muted. */
  playSfx(tag: string) {
    if (!this.player || this.disposed || this.settings.muted || this.settings.sfxVolume <= 0) return;
    void this.manifest.then((manifest) => {
      if (!this.disposed) this.player?.playSfx(tag, manifest?.assets ?? null);
    });
  }

  /** Lets the player start music: the Engine waits for an interaction before it plays anything. */
  unlock() {
    this.player?.unlock();
  }

  /** Generation is on as saved, and on the connection a request started with (compared by value, not identity). */
  private canGenerate(connection = this.saved.audioConnectionId) {
    const settings = this.saved;
    return (
      settings.generate && !settings.muted && settings.musicVolume > 0 && settings.audioConnectionId === connection
    );
  }

  private play(tag: string, assets: AssetMap | null) {
    if (!this.player || tag === this.currentTag) return;
    this.player.playMusic(tag, assets);
    this.currentTag = tag;
    this.played = [tag, ...this.played.filter((item) => item !== tag)];
  }

  /**
   * #2636: a stock track for the cue from these assets (lib/audio.ts stockMusic), or the Engine's own pick for its
   * stand-in cue when none fits there. `keep`: the cue did not change, so a fitting track playing stays.
   */
  private stock(cue: MusicMood, assets: AssetMap, keep: boolean): string | null {
    return (
      stockMusic(cue, Object.keys(assets), { playing: this.currentTag, played: this.played, keep }) ??
      this.audio?.selectDefaultMusic(ENGINE_MUSIC_CUE[cue], { assets }, { currentTag: this.currentTag }) ??
      null
    );
  }

  /** A recorded track whose file the Engine still lists (or one made in this visit, which its manifest predates). */
  private listed(track: SoundtrackTrack, manifest: AssetManifest | null) {
    return !manifest || !!manifest.assets[track.tag] || this.fresh.has(track.tag);
  }

  /** The story's track for a cue: the current connection's first, then any other (playing one costs nothing). */
  private trackFor(cue: MusicMood, connection: string, manifest: AssetManifest | null) {
    const usable = (track: SoundtrackTrack) => track.cue === cue && this.listed(track, manifest);
    return (
      this.tracks.find((track) => usable(track) && !!connection && track.connectionId === connection) ??
      this.tracks.find(usable) ??
      null
    );
  }

  /** Plays the cue now held (never throws: a scene goes on without music). */
  private async applyCue(force = false) {
    try {
      await this.playCue(force);
    } catch (error) {
      console.warn("Otome Hearth could not play music", error);
    }
  }

  /** The music held now: its mood, and the chapter whose theme plays in its place. */
  private heldMusic(): { cue: MusicMood | null; chapter: ChapterCue | null } {
    const held = this.effectiveCue();
    const descriptor = held && typeof held === "object" ? held : null;
    // A saved theme plays wherever it is held (the Album's Soundtrack holds one whatever the settings are now); only
    // making one waits for chapter themes.
    const chapter =
      descriptor && (descriptor.track || (this.saved.generate && this.saved.chapterThemes)) ? descriptor : null;
    return { cue: descriptor ? descriptor.mood : (held as MusicMood | null), chapter };
  }

  /** The generated track the music held now would be (a mood's, or its chapter's theme), as `failed` names it. */
  private heldTrackCue(): string | null {
    const { cue, chapter } = this.heldMusic();
    return chapter ? chapterMusicCue(chapter.chapterKey) : cue;
  }

  private async playCue(force: boolean) {
    if (!this.player || this.disposed) return;
    const { cue, chapter } = this.heldMusic();
    const identity = chapter ? `${chapterMusicCue(chapter.chapterKey)}:${chapter.track?.tag ?? ""}` : cue;
    if (!force && identity === this.currentCue) return;
    const revision = (this.revision += 1);
    this.currentCue = identity;
    if (!cue) {
      if (this.currentTag) this.player.stopMusic();
      this.currentTag = null;
      return;
    }
    // Folder contents can change in Assets during this visit. Refresh on an actual cue/source change, not renders;
    // an offline read keeps the last usable manifest instead of interrupting already available music.
    if (!this.saved.generate && this.saved.musicFolder) {
      const refreshed = await this.readManifest();
      if (this.disposed || revision !== this.revision) return;
      if (refreshed) this.manifest = Promise.resolve(refreshed);
    }
    const manifest = await this.manifest;
    if (this.disposed || revision !== this.revision) return;
    // The same cue played again (a track landing, a retry, a save) keeps a fitting stock track: no restart, no shuffle.
    const keep = identity === this.pickedCue;
    this.pickedCue = identity;
    // A held chapter theme is that track, so a chosen folder never stands in for it (the reader holds one only while
    // generation is on, when no folder plays).
    if (!this.saved.generate && this.saved.musicFolder && !chapter) {
      if (!manifest) return;
      const assets = musicAssetsInFolder(manifest.assets, this.saved.musicFolder);
      const tags = Object.keys(assets);
      if (tags.length) {
        this.unavailableMusicFolder = "";
        const others = tags.filter((tag) => tag !== this.currentTag);
        const choices = others.length ? others : tags;
        this.play(this.stock(cue, assets, keep) || choices[Math.floor(Math.random() * choices.length)]!, assets);
        return;
      }
      if (this.unavailableMusicFolder !== this.saved.musicFolder) {
        this.unavailableMusicFolder = this.saved.musicFolder;
        this.notify("musicFolderUnavailable");
      }
      const stock = this.stock(cue, manifest.assets, keep);
      if (stock) this.play(stock, manifest.assets);
      else {
        this.player.stopMusic();
        this.currentTag = null;
      }
      return;
    }
    if (chapter) {
      const track = this.chapterTracks.get(chapter.chapterKey) ?? chapter.track;
      if (track && this.listed(track, manifest)) {
        this.play(track.tag, { [track.tag]: { path: track.path } });
        return;
      }
      // Keep the music already playing until this chapter's theme is ready, also when generation fails.
      if (!this.currentTag && manifest) {
        const stock = this.stock(cue, manifest.assets, keep);
        if (stock) this.play(stock, manifest.assets);
      }
      // A saved theme is never paid for again, even if its Engine file was deleted. Fresh tracks pass listed above.
      if (track) {
        if (!this.unavailableChapterTracks.has(track.tag)) {
          this.unavailableChapterTracks.add(track.tag);
          this.notify("chapterMusicUnavailable");
        }
        return;
      }
      if (!this.canGenerate()) return;
      const made = await this.generate(cue, chapter);
      if (made && !this.disposed && revision === this.revision)
        this.play(made.tag, { [made.tag]: { path: made.path } });
      return;
    }
    const connection = this.settings.audioConnectionId || this.probedConnection;
    const track = this.trackFor(cue, connection, manifest);
    if (track) this.play(track.tag, { [track.tag]: { path: track.path } });
    else {
      const stock = manifest ? this.stock(cue, manifest.assets, keep) : null;
      if (stock && manifest) this.play(stock, manifest.assets);
    }
    if (!this.canGenerate() || (track && !!connection && track.connectionId === connection)) return;
    const made = await this.generate(cue);
    if (made && !this.disposed && revision === this.revision) this.play(made.tag, { [made.tag]: { path: made.path } });
  }

  private abortGeneration() {
    for (const request of this.requests) request.abort();
    this.requests.clear();
  }

  /** GET /api/audio/config for a connection ("" asks about the Engine's default); null when it cannot be read. */
  private probe(connection: string): Promise<AudioReadiness | null> {
    const query = connection ? `?audioConnectionId=${encodeURIComponent(connection)}` : "";
    return api.get<AudioReadiness>(`/audio/config${query}`).catch(() => null);
  }

  private ready(connection: string): Promise<AudioReadiness | null> {
    const cached = this.readiness;
    if (cached && cached.connection === connection && Date.now() - cached.at < PROBE_MS) return cached.promise;
    const promise = this.probe(connection);
    this.readiness = { at: Date.now(), connection, promise };
    // An unreadable answer is not kept: the next ask (a retry) reads again.
    void promise.then((readiness) => {
      if (!readiness && this.readiness?.promise === promise) this.readiness = null;
    });
    return promise;
  }

  /** Makes the cue's track once on this story's audio connection; null when it cannot or did not. */
  private generate(cue: MusicMood, chapter?: ChapterCue): Promise<SoundtrackTrack | null> {
    const chosen = this.saved.audioConnectionId;
    const deps = this.deps;
    if (!deps) return Promise.resolve(null);
    const trackCue = chapter ? chapterMusicCue(chapter.chapterKey) : cue;
    // The rounds of tries this ask belongs to, taken before the readiness check: Try again may replace them meanwhile.
    const rounds = [...this.retries.values()].filter((retry) => retry.cue === trackCue);
    const job = (async (): Promise<SoundtrackTrack | null> => {
      const readiness = await this.ready(chosen);
      const manifest = await this.manifest;
      if (this.disposed || !this.canGenerate(chosen)) return null;
      if (chapter && !this.saved.chapterThemes) return null;
      // A due retry whose readiness check cannot be read counts as that retry failing, so the next one still comes.
      // A round Try again started after this check began is not charged with it.
      if (!readiness) {
        for (const [id, retry] of this.retries) {
          if (rounds.includes(retry) && !this.failed.has(id) && !this.pending.has(id))
            this.failedTrack(id, trackCue, chapter ? "chapterMusicFailed" : "musicFailed");
        }
        return null;
      }
      if (!readiness.configured || !readiness.connectionId || readiness.music !== true) return null;
      const connectionId = chosen || readiness.connectionId;
      this.probedConnection = connectionId;
      const id = `${connectionId}:${trackCue}`;
      // A record whose file is gone from the Engine is made again (the stock track plays meanwhile).
      const owned = chapter
        ? (this.chapterTracks.get(chapter.chapterKey) ?? chapter.track)
        : this.tracks.find((track) => track.cue === cue && track.connectionId === connectionId);
      if (owned && this.listed(owned, manifest)) return owned;
      if (this.failed.has(id)) return null;
      const running = this.pending.get(id);
      if (running) return running;
      const request = this.makeTrack(trackCue, chosen, connectionId, deps, chapter?.chapterKey).finally(() =>
        this.pending.delete(id),
      );
      this.pending.set(id, request);
      return request;
    })();
    return job;
  }

  private async makeTrack(
    cue: string,
    chosen: string,
    connectionId: string,
    deps: ControllerDeps,
    chapterKey?: string,
  ): Promise<SoundtrackTrack | null> {
    const key = forgeSoundtrackContextKey(runIdOf(this.runKey), connectionId, cue);
    const abort = new AbortController();
    this.requests.add(abort);
    try {
      // A track the Engine already filed under this story's key (its record failed last time) is never paid twice.
      const manifest = await this.manifest;
      const prefix = `music:contexts:${MUSIC_SCOPE}:${key}:`;
      const filed = Object.entries(manifest?.assets ?? {}).find(([tag]) => tag.startsWith(prefix));
      let asset: { tag: string; path: string };
      if (filed) asset = { tag: filed[0], path: filed[1].path };
      else {
        const brief = await deps.post<{ prompt?: unknown }>(
          `/runs/${encodeURIComponent(this.runKey)}/audio/brief`,
          chapterKey ? { chapterKey } : { cue },
          { signal: abort.signal },
        );
        const prompt = typeof brief?.prompt === "string" ? brief.prompt.trim() : "";
        if (!prompt) throw new Error("The music brief was empty");
        // The player may have turned generation off while the brief was written: the paid call is then never made.
        if (!this.canGenerate(chosen) || (chapterKey && !this.saved.chapterThemes)) abort.abort();
        abort.signal.throwIfAborted();
        const made = await api.post<{ tag?: unknown; path?: unknown }>(
          "/audio/generate",
          {
            kind: "music",
            prompt,
            audioConnectionId: connectionId,
            debugMode: deps.debugMode,
            context: { scope: MUSIC_SCOPE, key, lengthMs: MUSIC_LENGTH_MS },
          },
          { signal: abort.signal },
        );
        if (typeof made?.tag !== "string" || typeof made.path !== "string") throw new Error("No audio asset came back");
        asset = { tag: made.tag, path: made.path };
      }
      const track: SoundtrackTrack = { cue, connectionId, tag: asset.tag, path: asset.path };
      this.retries.delete(`${connectionId}:${cue}`);
      this.fresh.add(track.tag);
      if (chapterKey) this.chapterTracks.set(chapterKey, track);
      else this.tracks = [...this.tracks.filter((item) => item.tag !== track.tag), track];
      // Recorded on the story, so the next visit plays it with no new call. A failed record keeps it for this visit;
      // the next one finds the file under the same key.
      try {
        const saved = await deps.post<{ tracks?: unknown; track?: SoundtrackTrack }>(
          `/runs/${encodeURIComponent(this.runKey)}/audio/track`,
          {
            ...track,
            ...(chapterKey ? { chapterKey } : {}),
          },
        );
        if (chapterKey && saved?.track) {
          this.fresh.add(saved.track.tag);
          this.chapterTracks.set(chapterKey, saved.track);
          return saved.track;
        }
        if (!chapterKey && Array.isArray(saved?.tracks)) deps.onTracks(saved.tracks as SoundtrackTrack[]);
      } catch (error) {
        console.warn("Otome Hearth could not record a generated track", error);
      }
      return track;
    } catch (error) {
      if (!abort.signal.aborted && (error as { name?: string })?.name !== "AbortError") {
        console.warn("Otome Hearth could not generate music", error);
        this.failedTrack(`${connectionId}:${cue}`, cue, chapterKey ? "chapterMusicFailed" : "musicFailed");
      }
      return null;
    } finally {
      this.requests.delete(abort);
    }
  }

  /**
   * A track that failed waits for its retry (MUSIC_RETRY_MS), which lifts the failure and, when its cue is still held
   * and generation is on as saved, asks for it again at once; the cue held then keeps its stock track. The failure
   * after the last retry is said, and waits for Try again or a new music source. A due retry whose readiness check
   * cannot be read (generate) fails here too.
   */
  private failedTrack(id: string, cue: string, notice: "musicFailed" | "chapterMusicFailed") {
    this.failed.add(id);
    const retry = this.retries.get(id) ?? { cue, failures: 0 };
    const wait = MUSIC_RETRY_MS[retry.failures];
    retry.failures += 1;
    this.retries.set(id, retry);
    if (wait === undefined) {
      this.notify(notice);
      return;
    }
    retry.timer = setTimeout(() => {
      retry.timer = undefined;
      if (this.disposed || this.retries.get(id) !== retry) return;
      this.failed.delete(id);
      if (this.canGenerate() && this.heldTrackCue() === cue) void this.applyCue(true);
    }, wait);
  }

  /**
   * The music notice's Try again: a fresh round of tries for the music held now, which may end in the notice again. The
   * Engine's readiness is read again.
   */
  retryMusic() {
    const cue = this.heldTrackCue();
    if (this.disposed || !cue) return;
    this.readiness = null;
    // Its records start over rather than go, so a try the Engine cannot answer still counts (generate).
    for (const [id, retry] of this.retries) {
      if (retry.cue !== cue) continue;
      clearTimeout(retry.timer);
      this.retries.set(id, { cue, failures: 0 });
      this.failed.delete(id);
    }
    void this.applyCue(true);
  }

  private clearRetries() {
    for (const retry of this.retries.values()) clearTimeout(retry.timer);
    this.retries.clear();
  }

  // Sound cues (#2585)

  /** True when this line's sound cue would play with the current settings (its clip may still not come). */
  wouldSound(segment: Segment): boolean {
    return !!this.player && !this.disposed && wouldPlaySound(this.settings, segment);
  }

  /**
   * Plays a narration line's sound cue as soon as its clip is ready (at once when it was made ahead), unless the
   * returned cancel was called first (the reader left the line), the story's audio was let go, or the settings do not
   * play it, now or as the clip is ready. The reader asks once for a line, as it appears: a mute that ends before the
   * clip is ready loses nothing, and one after it plays nothing again. Never throws and never rejects: the scene goes
   * on without the sound.
   */
  playSound(segment: Segment): () => void {
    let wanted = this.wouldSound(segment);
    if (wanted) {
      void this.soundClip(segment)
        .then((clip) => {
          if (!clip || !wanted || !this.wouldSound(segment)) return;
          this.player?.playSfx(clip.tag, { [clip.tag]: { path: clip.path } });
        })
        .catch((error: unknown) => console.warn("Otome Hearth could not play a sound effect", error));
    }
    return () => {
      wanted = false;
    };
  }

  /** Sound cues are on as saved, and on the connection a request started with: only then is a sound made (paid for). */
  private canSound(connection: string) {
    return !this.disposed && soundsOn(this.saved) && this.saved.audioConnectionId === connection;
  }

  /** A sound notice shows once until the sound settings change: a scene with five cues never says it five times. */
  private soundNotice(kind: "soundFailed" | "soundUnavailable") {
    if (this.soundNotices.has(kind)) return;
    this.soundNotices.add(kind);
    this.notify(kind);
  }

  private abortSounds() {
    for (const request of this.soundRequests) request.abort();
    this.soundRequests.clear();
  }

  /**
   * The connection that makes sounds: the story's own when it has sound effects turned on, otherwise the Engine's
   * default Music & Sound Effects connection when that has; "" when neither can. A connection that cannot be read
   * (offline, or it is gone) cannot.
   */
  private soundConnection(chosen: string): Promise<string> {
    const cached = this.soundProbe;
    if (cached && cached.chosen === chosen && Date.now() - cached.at < PROBE_MS) return cached.promise;
    const makes = (connection: string) =>
      this.probe(connection).then((readiness) =>
        readiness?.soundEffects === true ? connection || readiness.connectionId || "" : "",
      );
    const promise = (chosen ? makes(chosen) : Promise.resolve("")).then((own) => own || makes(""));
    this.soundProbe = { at: Date.now(), chosen, promise };
    return promise;
  }

  /**
   * A line's sound clip, shared by everyone who asks for the same sound; null when sounds are off as saved, no
   * connection makes them, or it could not be made. Never rejects.
   */
  private async soundClip(segment: Segment): Promise<SoundClip | null> {
    const sound = segment.sound?.trim();
    const chosen = this.saved.audioConnectionId;
    if (!sound || !this.canSound(chosen)) return null;
    const connectionId = await this.soundConnection(chosen);
    // The player may have turned sounds off, or chosen another connection, while the Engine was asked.
    if (!this.canSound(chosen)) return null;
    if (!connectionId) {
      this.soundNotice("soundUnavailable");
      return null;
    }
    const id = `${connectionId}:${soundKey(sound)}`;
    const known = this.soundClips.get(id);
    if (known) return known;
    const clip: Promise<SoundClip | null> = this.makeSound(sound, connectionId).catch(() => {
      // A stopped request is no failure: the sound is asked for again the next time a line wants it.
      if (this.soundClips.get(id) === clip) this.soundClips.delete(id);
      return null;
    });
    this.soundClips.set(id, clip);
    return clip;
  }

  /** The paid call for one sound. Null when it failed (said once, and kept); rejects only when it was stopped. */
  private async makeSound(sound: string, connectionId: string): Promise<SoundClip | null> {
    const abort = new AbortController();
    this.soundRequests.add(abort);
    try {
      // No `context`: the Engine files a sound effect by its words, so the same words are made once and then reused.
      const made = await api.post<{ tag?: unknown; path?: unknown }>(
        "/audio/generate",
        { kind: "sfx", prompt: sound, audioConnectionId: connectionId, debugMode: this.deps?.debugMode === true },
        { signal: abort.signal },
      );
      if (typeof made?.tag !== "string" || typeof made.path !== "string") throw new Error("No audio asset came back");
      return { tag: made.tag, path: made.path };
    } catch (error) {
      if (abort.signal.aborted || (error as { name?: string })?.name === "AbortError") throw error;
      console.warn("Otome Hearth could not make a sound effect", error);
      this.soundNotice("soundFailed");
      // As VoicePrep does for a voice that failed: the sounds still waiting are let go until the next line hands them
      // over, so a provider that refuses every sound gets one request per line shown, not one per waiting sound.
      this.soundPrep.set([]);
      return null;
    } finally {
      this.soundRequests.delete(abort);
    }
  }

  // Voices

  private get voicePrefix() {
    return `otome-forge:${this.runKey}:`;
  }

  /** True when this line would be voiced with the current settings (its voice may still turn out to be none). */
  wouldSpeak(segment: Segment): boolean {
    const deps = this.deps;
    if (!deps || ttsUnavailableReason) return false;
    return wouldVoice(this.settings, lineSpeaker(segment, deps.lis, deps.player, deps.friends));
  }

  private readTtsConfig(): Promise<unknown> {
    const cached = this.ttsConfig;
    if (cached && Date.now() - cached.at < TTS_CONFIG_MS) return cached.promise;
    const promise = api.get<unknown>("/tts/config").catch((error: unknown) => {
      this.ttsConfig = null;
      throw error;
    });
    this.ttsConfig = { at: Date.now(), promise };
    return promise;
  }

  /** The connection's voices, once per connection for this visit; a failed read is not kept. */
  private listVoices = (config: unknown): Promise<string[]> => {
    const id = isRecord(config) && typeof config.connectionId === "string" ? config.connectionId : "";
    const listed = this.voiceLists.get(id);
    if (listed) return listed;
    const request = api
      .get<{ voices?: unknown }>(`/tts/voices${id ? `?connectionId=${encodeURIComponent(id)}` : ""}`)
      .then((result) =>
        [
          ...new Set(
            (Array.isArray(result?.voices) ? result.voices : []).filter(
              (voice): voice is string => typeof voice === "string" && !!voice,
            ),
          ),
        ].sort(),
      )
      .catch((error: unknown) => {
        this.voiceLists.delete(id);
        throw error;
      });
    this.voiceLists.set(id, request);
    return request;
  };

  /**
   * Voices one line (stopping any other); resolves when it has played, or at once when nobody would voice it. `cache`
   * false voices it with no cache key.
   */
  async speak(segment: Segment, ref: string, { cache = true }: { cache?: boolean } = {}): Promise<SpeakOutcome> {
    const deps = this.deps;
    const settings = this.settings;
    const speaker = deps ? lineSpeaker(segment, deps.lis, deps.player, deps.friends) : null;
    if (this.disposed || ttsUnavailableReason || !wouldVoice(settings, speaker)) return "silent";
    this.stopVoice();
    const abort = new AbortController();
    this.voiceAbort = abort;
    this.update({ speaking: ref });
    try {
      const made = await this.voiceRequest(segment, ref, speaker, settings, cache);
      if (abort.signal.aborted || this.disposed) return "stopped";
      if (!made) return "silent";
      await ttsService.speakSequence([made.request], `${this.voicePrefix}${(this.voiceIndex += 1)}`, {
        signal: abort.signal,
        volume: settings.dialogueVolume,
        muted: settings.muted,
        throwOnError: true,
        audioConnectionId: made.connectionId,
      });
      return abort.signal.aborted ? "stopped" : "spoken";
    } catch (error) {
      if (abort.signal.aborted || (error as { name?: string })?.name === "AbortError") return "stopped";
      console.warn("Otome Hearth could not voice a line", error);
      this.notify("voiceFailed");
      return "failed";
    } finally {
      if (this.voiceAbort === abort) {
        this.voiceAbort = null;
        this.update({ speaking: null });
      }
    }
  }

  /** A line's voice request (lib/audio.ts lineVoiceRequest) and the speech connection; null when it has no voice. */
  private async voiceRequest(
    segment: Segment,
    ref: string,
    speaker: LineSpeaker,
    settings: AudioSettings,
    cache: boolean,
  ) {
    const config = await this.readTtsConfig();
    const voice = await lineVoice(config, speaker, speaker.cast || settings.otherVoices, this.listVoices);
    if (!voice) return null;
    const connectionId = isRecord(config) && typeof config.connectionId === "string" ? config.connectionId : "";
    return { request: lineVoiceRequest(this.runKey, ref, segment, speaker, voice, settings, cache), connectionId };
  }

  /**
   * Makes these lines' voices ahead, in order, so each plays as its text starts; the newest list replaces the lines
   * still waiting. Nothing on an Engine without prepareAudio, or for lines the settings would not voice. #2585: the
   * sound cues among them are made ahead the same way, whatever the voice service can do.
   */
  prepare(lines: readonly PrepLine[]) {
    this.voicePrep?.set(this.disposed || ttsUnavailableReason ? [] : lines);
    this.soundPrep.set(lines.filter((line) => this.wouldSound(line.segment)));
  }

  private async prepareLine(line: PrepLine, prepare: PrepareAudio) {
    const deps = this.deps;
    const settings = this.settings;
    const speaker = deps ? lineSpeaker(line.segment, deps.lis, deps.player, deps.friends) : null;
    if (this.disposed || !wouldVoice(settings, speaker)) return;
    const made = await this.voiceRequest(line.segment, line.ref, speaker, settings, true);
    if (!made || this.disposed || !wouldVoice(this.settings, speaker)) return;
    const { text, ...request } = made.request;
    await prepare(text, { ...request, audioConnectionId: made.connectionId });
  }

  stopVoice() {
    this.voiceAbort?.abort();
    this.voiceAbort = null;
    if (this.snapshot.speaking) this.update({ speaking: null });
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.musicFade !== null) window.clearInterval(this.musicFade);
    this.voicePrep?.reset();
    this.soundPrep.reset();
    this.abortGeneration();
    this.clearRetries();
    this.abortSounds();
    this.stopVoice();
    this.player?.dispose();
    this.listeners.clear();
  }
}

// React

const OtomeAudioContext = createContext<OtomeAudioController | null>(null);

interface ProviderProps {
  /** The story whose music and voices play; none, no audio. */
  run: RunView | null;
  /** The cue while no screen holds one (Home and the story screens: "home"); null is silence. */
  cue?: MusicMood | null;
  children: ReactNode;
}

/** The story's audio for everything inside it. Inside another provider it adds nothing: the outer one plays. */
export function OtomeAudioProvider({ run, cue = null, children }: ProviderProps) {
  const outer = useContext(OtomeAudioContext);
  return outer ? createElement(Fragment, null, children) : createElement(AudioScope, { run, cue, children });
}

function AudioScope({ run, cue = null, children }: ProviderProps) {
  const otome = useOtomeApi();
  const queryClient = useQueryClient();
  const { debugMode } = useOtomeProps();
  const runKey = run?.runKey ?? null;
  const [controller, setController] = useState<OtomeAudioController | null>(null);

  useEffect(() => {
    if (!runKey) return;
    const made = new OtomeAudioController(runKey);
    setController(made);
    return () => {
      made.dispose();
      setController((current) => (current === made ? null : current));
    };
  }, [runKey]);

  controller?.setDeps({
    post: otome.post,
    debugMode,
    lis: run?.lis ?? [],
    friends: run?.friends ?? [],
    player: run?.player ?? { name: "", personaId: "" },
    onTracks: (tracks) => {
      if (!runKey) return;
      patchRun(queryClient, runKey, (view) => ({
        ...view,
        world: { ...view.world, audio: { ...view.world.audio, tracks } },
      }));
    },
  });

  // Keyed on the saved values, not the record: a track landing (or a refetch) gives world.audio a new identity, and
  // configuring again then would undo a Settings → Audio preview of Mute or the volumes.
  const settingsKey = JSON.stringify(normalizeOtomeAudio(run?.world.audio));
  const settings = useMemo(() => JSON.parse(settingsKey) as AudioSettings, [settingsKey]);
  useEffect(() => controller?.configure(settings), [controller, settings]);
  const world = run?.world ?? null;
  useEffect(() => {
    if (controller && world) controller.setTracks(worldTracks(world));
  }, [controller, world]);
  useEffect(() => controller?.setBaseCue(cue), [controller, cue]);

  // The Engine starts no sound before an interaction; any tap or key inside the game counts.
  useEffect(() => {
    if (!controller) return;
    const unlock = (event: Event) => {
      const target = event.target as Element | null;
      if (target?.closest?.("[data-otome-forge-root]")) controller.unlock();
    };
    document.addEventListener("pointerdown", unlock, true);
    document.addEventListener("keydown", unlock, true);
    return () => {
      document.removeEventListener("pointerdown", unlock, true);
      document.removeEventListener("keydown", unlock, true);
    };
  }, [controller]);

  return createElement(OtomeAudioContext.Provider, { value: controller }, children);
}

/** The story's audio controller, or null outside a provider (or before it is ready): then nothing plays. */
export function useOtomeAudio(): OtomeAudioController | null {
  return useContext(OtomeAudioContext);
}

const NO_SNAPSHOT: AudioSnapshot = { notice: null, speaking: null, settings: 0 };
const noSubscription = () => () => undefined;

/** The newest audio notice and the line being voiced. */
export function useAudioSnapshot(): AudioSnapshot {
  const audio = useOtomeAudio();
  return useSyncExternalStore(
    audio?.subscribe ?? noSubscription,
    audio ? audio.getSnapshot : () => NO_SNAPSHOT,
    () => NO_SNAPSHOT,
  );
}

/** Holds a music cue while the calling screen shows; null holds silence, undefined lets the cue beneath play. */
export function useMusicCue(cue: HeldCue) {
  const audio = useOtomeAudio();
  const claim = useRef<CueClaim | null>(null);
  const latest = useRef(cue);
  latest.current = cue;
  useEffect(() => {
    if (!audio) return;
    const held = audio.claim(latest.current);
    claim.current = held;
    return () => {
      held.release();
      if (claim.current === held) claim.current = null;
    };
  }, [audio]);
  useEffect(() => claim.current?.set(cue), [cue]);
}
