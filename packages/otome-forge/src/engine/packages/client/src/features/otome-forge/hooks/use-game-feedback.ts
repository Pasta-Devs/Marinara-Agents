// ──────────────────────────────────────────────
// Otome Hearth: a game screen's sounds and buzz (the Claw Machine's, and Pinball's since 0.66.0)
// ──────────────────────────────────────────────
// Sounds play through the Engine's audio service (Capability API 1.381) from its own sound library (`sfx:<folder>:<file>`
// tags), at the world's sound-effect volume, and never while Settings → Audio mutes everything: both are read as each
// sound plays, so a change there applies at once. The screen's own Sound and Vibration toggles come in as `sound` and
// `vibrate`. Without the service (an older Engine) the game is silent; a phone without vibration never buzzes.
import { useEffect, useMemo, useRef } from "react";
import { host } from "marinara:host";
import { useOtomeAudio } from "./use-otome-audio";

interface HostAudioPlayer {
  playSfx(tag: string, assets?: unknown): void;
  setVolumes?(volumes: { music: number; sfx: number }): void;
  unlock(): void;
  dispose(): void;
}
interface HostAudio {
  createPlayer(): HostAudioPlayer;
  getAssetManifest?: () => Promise<{ assets?: unknown }>;
}

/** The Engine's audio service, when this Engine has it (Capability API 1.381). */
function hostAudio(): HostAudio | null {
  const services = (host as { services?: { audio?: Partial<HostAudio> } }).services;
  const audio = services?.audio;
  return audio && typeof audio.createPlayer === "function" ? (audio as HostAudio) : null;
}

export interface GameFeedback {
  /** Plays the Engine sound `tag` (`sfx:ui:latch`), while Sound is on. */
  play: (tag: string) => void;
  /** Buzzes `pattern` (navigator.vibrate's), while Vibration is on. */
  buzz: (pattern: number | number[]) => void;
}

/** The screen's own player (disposed with it), the asset manifest it plays from, and the optional buzz. */
export function useGameFeedback(sound: boolean, vibrate: boolean): GameFeedback {
  const audio = useOtomeAudio();
  const audioRef = useRef(audio);
  audioRef.current = audio;
  const player = useRef<HostAudioPlayer | null>(null);
  const assets = useRef<unknown>(null);
  useEffect(() => {
    const audio = hostAudio();
    if (!audio) return;
    let live = true;
    try {
      player.current = audio.createPlayer();
    } catch {
      player.current = null;
    }
    void audio
      .getAssetManifest?.()
      .then((manifest) => {
        if (live) assets.current = manifest?.assets ?? null;
      })
      .catch(() => undefined);
    return () => {
      live = false;
      player.current?.dispose();
      player.current = null;
    };
  }, []);
  const soundRef = useRef(sound);
  const vibrateRef = useRef(vibrate);
  soundRef.current = sound;
  vibrateRef.current = vibrate;
  return useMemo(
    () => ({
      play: (tag) => {
        const settings = audioRef.current?.audioSettings;
        if (!soundRef.current || settings?.muted || (settings && settings.sfxVolume <= 0)) return;
        try {
          // The Engine's new player would otherwise play at its own default volume.
          if (settings) player.current?.setVolumes?.({ music: 0, sfx: settings.sfxVolume });
          player.current?.unlock();
          player.current?.playSfx(tag, assets.current);
        } catch {
          // Sound is optional.
        }
      },
      buzz: (pattern) => {
        if (!vibrateRef.current) return;
        try {
          navigator.vibrate?.(pattern);
        } catch {
          // So is the buzz.
        }
      },
    }),
    [],
  );
}

/** Whether this device can buzz at all: the Vibration toggle shows only where it can. */
export const canVibrate = () => {
  try {
    return typeof navigator !== "undefined" && typeof navigator.vibrate === "function";
  } catch {
    return false;
  }
};
