// Otome Hearth: the pure half of music, voices and sound cues. Which stock track plays for each story cue, who speaks a
// line (and whether anyone would voice it), the keys a line's audio is cached and generated under, and (#2585) whether
// a narration line's sound cue would play and which cues are the same sound.
// hooks/use-otome-audio.ts plays them through the Engine's player and voice service; this file has no host access, so
// the regressions run it as it is.
import { forgeSpeakerVoice, forgeStoryPersona, type ForgeVoiceSpeaker } from "@forge-kit/voice-picking.mjs";
import type {
  AudioSettings,
  Player,
  PlayerVoice,
  Pronouns,
  RunFriendView,
  RunLiView,
  Segment,
  SoundtrackTrack,
  WorldView,
} from "../shared/api-types";
import { sameName, type MusicMood } from "../shared/faces";
import { nameKey as coreNameKey } from "../shared/names";
import { voiceOf } from "./reader-state";

/** The Engine's stock cues (lib/audio-service.ts AudioMusicCue) Otome falls back on. */
export type EngineMusicCue = "home" | "happy" | "bond" | "tense" | "sad";

/**
 * The Engine's stock cue for each story cue. #2636: the Engine picks it from one state's folder, which in
 * its own library holds one calm and one tense track, so it only stands in when no track fits stockMusic.
 */
export const ENGINE_MUSIC_CUE: Record<MusicMood, EngineMusicCue> = {
  home: "home",
  date: "happy",
  tender: "bond",
  confession: "bond",
  tense: "tense",
  angst: "sad",
};

/** The Engine's state library (music/<state>/<genre>/<intensity>/<file>), the folders its own modes draw on. */
const STOCK_STATES = new Set(["exploration", "dialogue", "combat", "travel_rest"]);

/**
 * A library track's genre and intensity: the two folders after its state folder (music/<state>/<genre>/<intensity>/
 * <track>), also when that layout sits inside another folder (music/custom/<state>/...). Null for other tags and for
 * Otome's generated tracks (music/contexts/...).
 */
function stockKind(tag: string): { genre: string; intensity: string } | null {
  const parts = tag.toLowerCase().split(":");
  if (parts[0] !== "music" || parts[1] === "contexts") return null;
  const at = parts.findIndex((part, index) => index > 0 && index + 3 < parts.length && STOCK_STATES.has(part));
  return at < 0 ? null : { genre: parts[at + 1]!, intensity: parts[at + 2]! };
}

/**
 * #2636: a stock track for a story cue from the whole state library, as the Engine's modes move between its folders:
 * any calm track but a horror one for a calm cue, any tense or intense one for "tense". `played` lists the tracks
 * played in this visit, the newest first. A fitting track not played yet comes first (one at random), then the one
 * played longest ago, so a cue goes through every fitting track and never repeats the one playing while another
 * fits; `keep` (the cue did not change) keeps the one playing while it fits. Null when none fits.
 */
export function stockMusic(
  cue: MusicMood,
  tags: readonly string[],
  {
    playing = null,
    played = [],
    keep = false,
  }: { playing?: string | null; played?: readonly string[]; keep?: boolean },
): string | null {
  const fitting = tags.filter((tag) => {
    const kind = stockKind(tag);
    if (!kind) return false;
    return cue === "tense"
      ? kind.intensity === "tense" || kind.intensity === "intense"
      : kind.intensity === "calm" && kind.genre !== "horror";
  });
  if (keep && playing && fitting.includes(playing)) return playing;
  const fresh = fitting.filter((tag) => tag !== playing && !played.includes(tag));
  if (fresh.length) return fresh[Math.floor(Math.random() * fresh.length)]!;
  const others = fitting.filter((tag) => tag !== playing);
  others.sort((a, b) => played.indexOf(b) - played.indexOf(a));
  return others[0] ?? fitting[0] ?? null;
}

/** The package scope the Engine files Otome's generated music under (`music/contexts/otome-forge/...`). */
export const MUSIC_SCOPE = "otome-forge";
/** A generated cue's length. */
export const MUSIC_LENGTH_MS = 60_000;

/** The server's run id for a run key (S/ids.ts): the soundtrack's context key is made from it, on both sides. */
export const runIdOf = (runKey: string) => `otome-forge:${runKey}`;

/** A speaker as the kit's voice picker reads it, plus whether "voice everyone else" must be on to voice them. */
export interface LineSpeaker extends ForgeVoiceSpeaker {
  /**
   * A love interest, a friend (#2458) or the protagonist: voiced whenever voices are on. Anyone else needs "voice
   * everyone else".
   */
  cast: boolean;
  /** #2458: one of her friends: with no card, the voice the Engine assigned to their name comes first, as anyone else's. */
  friend?: true;
  /** #3137: the voice the player picked for the protagonist, or silence; absent: automatic. */
  ttsVoice?: PlayerVoice;
}

/** "male" or "female" from a love interest's pronouns, for the voice pool; "" when they say neither. */
export function pronounGender(pronouns: Pronouns | undefined): "male" | "female" | "" {
  const subject = pronouns?.subject?.trim().toLocaleLowerCase();
  return subject === "he" ? "male" : subject === "she" ? "female" : "";
}

/**
 * Who speaks a line, for the voice picker: a love interest (his Engine card's own voice when he has one, otherwise the
 * pool for his voice), the protagonist (#3137: the voice the player picked, else her persona's voice, else the one
 * assigned to her name, or silence), one of her friends (#2458: voiced as a love interest is), or anyone else (the pool for the line's gender). Narration and thoughts
 * are never voiced: null.
 */
export function lineSpeaker(
  segment: Segment,
  lis: readonly RunLiView[],
  player: Pick<Player, "name" | "personaId" | "ttsVoice">,
  friends: readonly RunFriendView[] = [],
): LineSpeaker | null {
  if (segment.thought || !segment.text.trim()) return null;
  const voice = voiceOf(segment, lis, player.name);
  if (voice.kind === "narration") return null;
  const picked = player.ttsVoice ? { ttsVoice: player.ttsVoice } : {};
  if (voice.kind === "protagonist") {
    return { name: player.name, characterId: player.personaId || null, persona: true, cast: true, ...picked };
  }
  if (voice.kind === "li") {
    const li = voice.li;
    const gender = li.voiceGender || segment.gender || pronounGender(li.pronouns);
    return {
      name: li.name,
      characterId: li.cardId || null,
      ...(gender ? { gender } : {}),
      cast: true,
    };
  }
  // "You", "me", or her first name where the cast could not settle it: her own voice, never the pool.
  const persona = forgeStoryPersona({ name: player.name, personaId: player.personaId }, voice.name);
  if (persona) return { name: persona.name, characterId: persona.characterId, persona: true, cast: true, ...picked };
  const friend = friends.find((candidate) => sameName(voice.name, candidate.name));
  if (friend) {
    const gender = friend.voiceGender || segment.gender || pronounGender(friend.pronouns);
    return {
      name: friend.name,
      characterId: friend.cardId || null,
      ...(gender ? { gender } : {}),
      cast: true,
      friend: true,
    };
  }
  return { name: voice.name, ...(segment.gender ? { gender: segment.gender } : {}), cast: false };
}

// The Engine's speaker-name normalizers (packages/client/src/lib/tts-dialogue.ts normalizeTTSCharacterName and
// normalizeTTSCharacterBaseName), which the host contract does not expose to packages.
const ttsName = (value: unknown) =>
  String(value ?? "")
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
function ttsBaseName(value: unknown): string {
  let name = ttsName(value);
  let previous = "";
  while (name && name !== previous) {
    previous = name;
    name = name
      .replace(/^[`*"'“”‘’]+|[`*"'“”‘’:]+$/g, "")
      .replace(/\s*(?:\([^()]*\)|\[[^\]]*\]|\{[^{}]*})\s*$/g, "")
      .trim();
  }
  return name.match(/^(.+?)\s+(?:[-–—:|])\s+[^-–—:|]+$/)?.[1]?.trim() || name;
}

/**
 * #3137: the voice service the Engine's TTS settings speak with, as its own getTTSVoiceSourceKey names it for a picked
 * voice: the Audio connection, or the source when the settings use none. "" while speech is off.
 */
export function speechSource(config: unknown): string {
  const settings = config as { enabled?: boolean; connectionId?: string; source?: string } | null;
  if (!settings || (!settings.connectionId && settings.enabled === false)) return "";
  return settings.connectionId?.trim() || `tts-source:${settings.source ?? ""}`;
}

/**
 * The voice an Engine voice row gives a speaker by name, as the Engine's resolveTTSVoiceForSpeaker does for one with no
 * card of its own: the row with the same name, else the rows with the same base name ("Pulcinella (Fatui)") when they
 * all name one voice. Rows are read from the same place the kit reads them (the connection's profile, or the config).
 * ponytail: no short-form match ("Junpei" for a card called "Junpei Iori", Engine #8638); move this into the kit's
 * forgeSpeakerVoice (and rebuild Gacha Forge) or use the Engine's resolver once the host contract exposes it.
 */
export function namedVoice(config: unknown, name: string): string | null {
  const settings = config as {
    enabled?: boolean;
    connectionId?: string;
    voiceAssignments?: unknown;
    connectionProfiles?: Record<string, { voiceAssignments?: unknown } | undefined>;
  } | null;
  if (!settings || (!settings.connectionId && settings.enabled === false)) return null;
  const assignments = settings.connectionId
    ? settings.connectionProfiles?.[settings.connectionId]?.voiceAssignments
    : settings.voiceAssignments;
  const rows = (Array.isArray(assignments) ? assignments : []).flatMap((row) =>
    row && typeof row.voice === "string" && row.voice.trim() && typeof row.characterName === "string"
      ? [{ name: row.characterName, voice: row.voice.trim() }]
      : [],
  );
  const exact = ttsName(name);
  const same = exact ? rows.find((row) => ttsName(row.name) === exact) : undefined;
  if (same) return same.voice;
  const base = ttsBaseName(name);
  const baseRows = base ? rows.filter((row) => ttsBaseName(row.name) === base) : [];
  if (baseRows.length) {
    const voices = new Set(baseRows.map((row) => row.voice));
    return voices.size === 1 ? [...voices][0]! : null;
  }
  const core = base ? coreNameKey(base) : "";
  const coreVoices = new Set(
    core ? rows.filter((row) => coreNameKey(ttsBaseName(row.name)) === core).map((row) => row.voice) : [],
  );
  return coreVoices.size === 1 ? [...coreVoices][0]! : null;
}

/**
 * The voice that reads a speaker's line: the kit's pick (a card's own row, the protagonist's persona, the NPC pool),
 * except that someone outside the cast with no card first takes the voice the Engine assigned to their name. #3135: the
 * protagonist takes it when their persona has no voice, or no persona is linked (one made new in setup has none).
 * #3137: a voice the player picked for the protagonist comes before both, on the voice service it was picked on.
 */
export async function lineVoice(
  config: unknown,
  speaker: LineSpeaker,
  others: boolean,
  listVoices: (config: unknown) => Promise<string[]>,
): Promise<string | null> {
  if (speaker.persona) {
    const picked = speaker.ttsVoice;
    if (picked && "id" in picked && picked.source === speechSource(config)) return picked.id;
    return (await forgeSpeakerVoice(config, speaker, others, listVoices)) ?? namedVoice(config, speaker.name);
  }
  const named = (!speaker.cast || speaker.friend) && !speaker.characterId ? namedVoice(config, speaker.name) : null;
  return named ?? forgeSpeakerVoice(config, speaker, others, listVoices);
}

/**
 * True when the settings would voice this speaker at all (the Engine may still have no voice for them). #3137: never
 * for a protagonist the player made silent.
 */
export function wouldVoice(settings: AudioSettings, speaker: LineSpeaker | null): speaker is LineSpeaker {
  if (!speaker || !settings.tts || settings.muted || settings.dialogueVolume <= 0) return false;
  if (speaker.ttsVoice && "silent" in speaker.ttsVoice) return false;
  return speaker.cast || settings.otherVoices;
}

/**
 * #2585: true when the settings play sound cues at all: Sound cues on, not muted, the effects volume above 0. Voices
 * are not needed.
 */
export const soundsOn = (settings: Pick<AudioSettings, "soundCues" | "muted" | "sfxVolume">): boolean =>
  settings.soundCues && !settings.muted && settings.sfxVolume > 0;

/** #2585: true when the settings would play this line's sound cue (Segment.sound: only a narration line has one). */
export function wouldPlaySound(
  settings: Pick<AudioSettings, "soundCues" | "muted" | "sfxVolume">,
  segment: Pick<Segment, "sound">,
): boolean {
  return soundsOn(settings) && !!segment.sound?.trim();
}

/**
 * #2585: the key two cues share when they are the same sound, as the Engine files a generated clip by its prompt
 * (trimmed, a run of whitespace as one space, lower-cased): the same words twice in a scene are made once.
 */
export const soundKey = (sound: string) => sound.trim().replace(/\s+/gu, " ").toLowerCase();

/**
 * The Engine's voice cache key for a line: one per line of each version of a beat (the backlog's favourite ref), so a
 * rewritten beat never replays the old clip. The Engine adds the connection, voice and speaker to it.
 */
export const voiceCacheKey = (runKey: string, ref: string) => `otome-forge:${runKey}:${ref}`;

/** A line as the Engine voices it: playing it and making it ahead send the same, so the clip made ahead is the one played. */
export interface LineVoiceRequest {
  text: string;
  speaker: string;
  voice: string;
  characterId?: string;
  cacheKey?: string;
}

/** A cue's part that asks for hesitation or rhythm ("stammering", "stutters", "hesitantly", "repeating", "repetitive"). */
const REPEATING_CUE = /\b(?:stammer|stutter|hesita|repe(?:at|tit))/iu;

/**
 * #2448: the cued line as the voice model gets it. ElevenLabs performs a hesitation or rhythm cue ([stammers],
 * [repeats]) by saying words twice, on top of any stammer the words already carry, so those parts of a cue are left
 * out: "[nervous, stammering]" is voiced as "[nervous]", and a cue with nothing else in it goes.
 */
export function voicedText(voiced: string): string {
  return voiced
    .replace(/\[([^\[\]\n]{1,80})\]/gu, (cue, inner: string) => {
      if (!REPEATING_CUE.test(inner)) return cue;
      const kept = inner.split(/\s*,\s*|\s+and\s+/u).filter((part) => part.trim() && !REPEATING_CUE.test(part));
      return kept.length ? `[${kept.join(", ")}]` : "";
    })
    .replace(/[ \t]{2,}/gu, " ")
    .trim();
}

/**
 * What a line is voiced with. With Emotion cues on, the line as written, cues and all (but voicedText's), kept
 * apart from the plain clip. A line voicedText changed has a key of its own, so a clip made with the cue it drops
 * before #2448 is never replayed. #2924: so does each version of a line the player edited, so a clip of its old words
 * or speaker is never replayed. `cache` false voices it with no cache key.
 */
export function lineVoiceRequest(
  runKey: string,
  ref: string,
  segment: Segment,
  speaker: LineSpeaker,
  voice: string,
  settings: Pick<AudioSettings, "emotionCues">,
  cache = true,
): LineVoiceRequest {
  const voiced = settings.emotionCues ? segment.voiced : undefined;
  const text = voiced ? voicedText(voiced) || segment.text : segment.text;
  const line = segment.edited ? `${ref}~edit${segment.edited}` : ref;
  const key = !voiced ? line : text === voiced ? `${line}~cues` : `${line}~cues2`;
  return {
    text,
    speaker: segment.speaker,
    voice,
    ...(speaker.characterId ? { characterId: speaker.characterId } : {}),
    ...(cache ? { cacheKey: voiceCacheKey(runKey, key) } : {}),
  };
}

/** A line whose voice (or, #2585, sound cue) may be made ahead, with its ref (lib/reader-state.ts lineRef). */
export interface PrepLine {
  segment: Segment;
  ref: string;
}

/**
 * Makes lines' voices ahead, one at a time and in order, so each plays as its text appears. The newest list replaces
 * the lines still waiting, and a line is asked for once (until `reset`: the voice settings changed). A failure drops
 * only the lines still waiting, until the next list comes (the reader hands one over at every line): a provider that
 * refuses every line then gets one request ahead per line shown, not one per waiting line, and a refused line never
 * stops the scenes and chapters after it (one failure used to stop them for the rest of the visit). A list
 * handed over while the failing line was being made is kept. A stopped wait (AbortError) is no failure, and
 * neither is one from a line asked for before the last reset. #2585: a scene's sound cues are made ahead by a second
 * one, keyed by the sound (soundKey), so the same sound is asked for once; `what` names what it makes in the console.
 */
export class VoicePrep {
  private waiting: PrepLine[] = [];
  private readonly asked = new Set<string>();
  private running = false;
  /** Counts resets, so a line asked for before one cannot drop the lines after it. */
  private settings = 0;
  /** Counts lists, so a failure drops only a list handed over before its line was asked for. */
  private lists = 0;

  constructor(
    private readonly make: (line: PrepLine) => Promise<void>,
    private readonly key: (line: PrepLine) => string,
    private readonly what = "voice a line",
  ) {}

  set(lines: readonly PrepLine[]) {
    this.waiting = lines.filter((line) => !this.asked.has(this.key(line)));
    this.lists += 1;
    if (!this.running) void this.run();
  }

  reset() {
    this.waiting = [];
    this.asked.clear();
    this.settings += 1;
  }

  private async run() {
    this.running = true;
    try {
      for (let line = this.waiting.shift(); line; line = this.waiting.shift()) {
        const key = this.key(line);
        if (this.asked.has(key)) continue;
        this.asked.add(key);
        const settings = this.settings;
        const list = this.lists;
        try {
          await this.make(line);
        } catch (error) {
          if ((error as { name?: string })?.name === "AbortError" || settings !== this.settings) continue;
          console.warn(`Otome Hearth could not ${this.what} ahead`, error);
          if (list === this.lists) this.waiting = [];
        }
      }
    } finally {
      this.running = false;
    }
  }
}

/**
 * The ref a Home tap line is voiced under: his id and a hash of the line, since the Engine keys a clip by its ref,
 * voice and speaker but never its text, and a new stage's pack may put other words in the same place. `kind` names
 * the screen's lines (the Claw Machine voices its pack lines as "claw").
 */
export function tapLineRef(li: string, text: string, kind = "tap"): string {
  // FNV-1a, 32 bits: plenty for a love interest's few dozen lines.
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  return `${kind}:${li}:${(hash >>> 0).toString(36)}`;
}

/** The tracks generated for this story (`world.audio.tracks`), as the server keeps them. */
export function worldTracks(world: WorldView): SoundtrackTrack[] {
  const tracks = world.audio?.tracks;
  return Array.isArray(tracks)
    ? tracks.filter(
        (track) =>
          !!track &&
          typeof track.cue === "string" &&
          typeof track.tag === "string" &&
          typeof track.path === "string" &&
          typeof track.connectionId === "string",
      )
    : [];
}
