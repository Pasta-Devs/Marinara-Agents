// ──────────────────────────────────────────────
// Otome Hearth: Goodnight's playthrough (#2587), the pure half: a night's lines played in order
// ──────────────────────────────────────────────
// SH/goodnight.ts has a night's shape: spoken lines (his) and sound lines (a sound effect each, never shown as text).
// screens/home/GoodnightSheet.tsx plays them through the story's audio and toys; this file has no host access, so the
// regressions run it with a fake voice, fake sounds and a fake clock.
// - Each line is reported as it starts (onLine): the window marks it, and the toys play the newest cue up to it
//   (lib/reader-state.ts hapticAt, the reader's rule), so a line's cues start as the line does.
// - A spoken line that is voiced is waited for: "spoken" goes on to the next line, "stopped" halts the playthrough
//   where it is, and "silent" or "failed" holds the line for a reading pause sized to it (autoDelay) first.
// - A spoken line nobody voices (a night read with the toys on) is held for the same reading pause.
// - A sound line starts its sound and goes on after SOUND_BEAT_MS: a sound is never waited for, and may ring on under
//   the next line.
// - cancel() stops it where it stands: a cancelled run starts no other line and reports nothing more.
import type { SpeakOutcome } from "../hooks/use-otome-audio";
import type { Segment } from "../shared/api-types";
import { autoDelay } from "./reader-state";

/** How long a sound line holds the playthrough before the next line starts under it. */
export const SOUND_BEAT_MS = 1_500;

/** True for a night's sound line: played as a sound effect, never shown as text. */
export const isSoundLine = (line: Pick<Segment, "sound">) => !!line.sound;

/** What a playthrough plays with: the story's audio in the window, fakes in the regressions. */
export interface GoodnightPlayer {
  /** True when this spoken line would be voiced now (the controller's wouldSpeak). */
  wouldSpeak: (line: Segment) => boolean;
  /** Voices a spoken line and resolves once it has played, or with why it did not (the controller's speak). */
  speak: (line: Segment, index: number) => Promise<SpeakOutcome>;
  /** Starts a sound line's sound (the controller's playSound). */
  playSound: (line: Segment) => void;
  /** Resolves after `ms`. */
  sleep: (ms: number) => Promise<void>;
  /** The playthrough stands at line `index`, which starts now. */
  onLine: (index: number) => void;
}

export interface GoodnightRun {
  /** Where it stopped: the line it was cancelled or halted on, or `lines.length` once the last line has played. */
  done: Promise<number>;
  cancel: () => void;
}

/**
 * Plays `lines` in order from line `from` (the start, or where a pause left it). The first line starts before this
 * returns.
 */
export function playGoodnight(lines: readonly Segment[], from: number, player: GoodnightPlayer): GoodnightRun {
  let cancelled = false;
  let wake: (outcome: "stopped") => void = () => undefined;
  // Whatever a line waits for gives way to a cancel at once, so `done` never waits on a voice or a clock let go.
  const stop = new Promise<"stopped">((resolve) => {
    wake = resolve;
  });
  const run = async (): Promise<number> => {
    for (let index = Math.max(0, from); index < lines.length; index += 1) {
      if (cancelled) return index;
      const line = lines[index]!;
      player.onLine(index);
      if (isSoundLine(line)) {
        player.playSound(line);
        await Promise.race([player.sleep(SOUND_BEAT_MS), stop]);
      } else {
        const outcome = player.wouldSpeak(line) ? await Promise.race([player.speak(line, index), stop]) : "silent";
        if (outcome === "stopped") return index;
        if (outcome !== "spoken") await Promise.race([player.sleep(autoDelay(line.text)), stop]);
      }
      if (cancelled) return index;
    }
    return lines.length;
  };
  return {
    done: run(),
    cancel: () => {
      cancelled = true;
      wake("stopped");
    },
  };
}
