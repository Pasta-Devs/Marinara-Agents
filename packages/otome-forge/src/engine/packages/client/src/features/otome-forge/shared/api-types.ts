// Otome Hearth: the wire contract between the package's routes and its client (types only)
// Imported by both bundles, so a code or field added on one side has to be handled on the other.
import type { ClimaxEnding, ClimaxMove, HisSideEntry, HisSideMoment, RouteEntry } from "./arcs";
import type { BirthdayOffer } from "./birthdays";
import type { BibleFile } from "./bible-file";
import type { ContentSettings, ImageRating, LimitId } from "./content";
import type { DatePlan, DateScore } from "./dates";
import type { Prestige, PrestigeKind } from "./economy";
import type { Face, MusicMood } from "./faces";
import type { FriendBible, FriendState, FriendStoryKind } from "./friends";
import type { ClawRound } from "./claw";
import type { HearthMood, HearthState } from "./hearth";
import type { KittyRound } from "./kitty";
import type { PinballState } from "./pinball";
import type { McQuizAnswers, McSheet } from "./mc-quiz";
import type { ReadHimPaid } from "./read-him";
import type { NotebookEntry, ReadMePaid } from "./read-me";
import type { TarotPaid } from "./tarot";
import type { ClawLineKind, CookLineKind, KittyLineKind, PinballLineKind, TapZone, TimeOfDay } from "./home";
import type { FigurinePicture, GiftId } from "./shop";
import type { PlayerSticker } from "./stickers";
import type { ChapterWardrobe } from "./wardrobe";
import type { BannerKind, ItemKind, PityCounter, Rarity, UnseenCounts } from "./wish";

export type {
  ClimaxEnding,
  ClimaxKind,
  ClimaxMove,
  CloserEnding,
  CloserMove,
  ConfrontationEnding,
  HisSideEntry,
  HisSideMoment,
  RouteEntry,
  RouteNext,
  Stance,
} from "./arcs";

/** The `code` of a failed route's `{error, code?}`; the client shows ui.otomeForge.errors.<code>. */
export type OtomeErrorCode =
  | "bad-request"
  | "age-gate"
  | "not-found"
  | "conflict"
  | "busy"
  | "locked"
  | "insufficient"
  | "declined"
  | "bad-format"
  | "no-connection"
  | "capacity"
  | "no-embeddings"
  /** #2503: the chapter's questions about the protagonist come first (POST .../chapters/:key/answers). */
  | "needs-answer"
  /** #2594: a connection's provider refused or failed the call; `provider` says which connection, and why. */
  | "provider";

/**
 * #2594: what a 502 `provider` adds to `{error, code}`: the job whose Settings connection failed (the one it fell back to
 * when its own is unset), that connection, and the provider's own reason, its first line cut short. A look's paint the
 * image connection refused keeps the same on its record and forge step, its `job` `image` (Settings → Images & videos), and
 * #3169 an animated scene its video connection refused (CgFilm), its `job` `video`.
 */
export interface OtomeProviderFailure {
  job: GenerationJob | "image" | "video";
  connectionId: string;
  reason: string;
}

/** What a failed route answers: English `error` for logs, its `code`, and a `provider` failure's or model call's job. */
export interface OtomeErrorBody {
  error: string;
  code?: OtomeErrorCode;
  provider?: OtomeProviderFailure;
  job?: GenerationJob;
}

export interface OtomeRunEntry {
  runKey: string;
  title: string;
  createdAt: string;
  lastPlayedAt: string | null;
}

/** The `otome-forge:index` document, as GET /index returns it with every field defaulted. */
export interface OtomeIndex {
  version: 1;
  runs: OtomeRunEntry[];
  /** The run key the picker opens, or null. Always one of `runs`. */
  activeRun: string | null;
  ageGate: { confirmedAt: string } | null;
  lastOpenedAt: string | null;
}

// Runs. The documents' full shapes; the server reads each through S/schemas, so every field is present.

/** `li-<name slug>-<4>`, from S/ids.ts. */
export type LiId = string;

export interface Pronouns {
  subject: string;
  object: string;
  possessive: string;
}

/** How a person is drawn: "adult {presentation}" goes on every image prompt. */
export type Presentation = "man" | "woman" | "person";

/** A paid image's record: marked pending before the call, never repainted without a tap. */
export type PaintState = "waiting-consent" | "pending" | "ready" | "failed" | "stopped";
export interface Paint {
  state: PaintState;
  at: string;
  url?: string;
  ref?: string;
  error?: string;
  /** #2594: beside a `failed` look the image connection refused, that connection and the provider's reason. */
  provider?: OtomeProviderFailure;
  /**
   * #2923: beside a story CG or a selfie `failed` at its paid call, the connection the call went to: Scene art's or the
   * Explicit pictures one. Absent on a failure saved before 0.77.0, or one that failed before it paid.
   */
  connection?: "scene" | "explicit";
}

/**
 * #3169: a key image's film (S/art/film.ts), the animated scene made from it: a paint's states and rules, but the clip
 * is a file of the package's own, `url` its address. `connection`, beside a failure of its paid call: the video
 * connection or the explicit videos' one. While a new film is made from a repainted picture, and when that fails,
 * `url` and `seconds` stay the old one's.
 */
export interface CgFilm {
  state: PaintState;
  at: string;
  url?: string;
  /** How long the clip was asked to be. */
  seconds?: number;
  error?: string;
  provider?: OtomeProviderFailure;
  connection?: "video" | "explicit";
}

/** A free derivative of a retained look, tagged with the Engine cleanup that produced it. */
export interface Cutout extends Paint {
  cleanupRevision?: number;
  /** Retain older derivatives for existing run deletion without deleting an image a live view may still show. */
  previousRefs?: string[];
}

/**
 * The model jobs a world names a connection for; a job without its own uses `narration`. #2728: `sex` writes the scenes
 * a plan marked as reaching sex, only while the hand-off is on (SH/content.ts sexHandoff).
 */
export type GenerationJob = "structured" | "narration" | "chat" | "compress" | "imagePrompts" | "videoPrompts" | "sex";
/** A NovelAI V4+ caption for one person in a key image (the Engine's characterPrompts): their part of the prompt. */
export interface CharacterCaption {
  name: string;
  prompt: string;
  negativePrompt?: string;
  position?: { x: number; y: number };
}

/**
 * A key image's prompt as the image prompt writer wrote it: the scene, and on NovelAI V4+ each person's caption.
 * `rating` is the picture's rating it was written under (S/prompts.ts effectiveImageRating) and `basis` a fingerprint of
 * its image connection, prompt form and people's looks (S/art/cg.ts promptBasis); a change of either writes it again.
 */
export interface CgWrittenPrompt {
  text: string;
  captions?: CharacterCaption[];
  rating?: ImageRating;
  basis?: string;
}

/**
 * #3169: a film's prompt as the video prompt writer wrote it, and the length it asked for. `basis` is a fingerprint of
 * all it was written from (S/art/film.ts writeFilmPrompt); a change of any writes it again.
 */
export interface FilmWrittenPrompt {
  text: string;
  seconds: number;
  basis: string;
  /** #3218: what the film's last frame shows, asked for only when that frame is painted too. */
  end?: string;
}

/**
 * #3218: a film's last frame, painted before its clip is paid for (S/art/cg.ts endPicture) and kept until the film is
 * made: its file in the package's own folder, and a fingerprint of all it was painted from.
 */
export interface CgFilmEnd {
  file: string;
  basis: string;
}

export interface Connections {
  narration: string;
  structured?: string;
  chat?: string;
  compress?: string;
  /** The connection that writes the story's key image prompts (S/art/cg.ts); absent, Messages' (chat). */
  imagePrompts?: string;
  /** #3169: the connection that writes the animated scenes' prompts (S/art/film.ts); absent, `imagePrompts`'. */
  videoPrompts?: string;
  /**
   * Memory recall embeddings (S/memory/recall-index.ts): the Engine connection whose own embedding model indexes
   * the chapter summaries; absent, the Engine's built-in local model. Never a text job's connection.
   */
  embeddings?: string;
  /**
   * #2728: the connection that writes the scenes that reach sex while World.sexScenes is on, under NSFW Heat
   * (SH/content.ts sexHandoff); every other scene stays with `narration`.
   */
  sex?: string;
}

export interface ImageSettings {
  /** The image-generation connection, or null for a world played without images. */
  connectionId: string | null;
  /**
   * Settings → Images & videos: the connection that paints the backgrounds (places), and the one that paints scene art (story
   * CGs, date keepsakes, hangout mementos and photos); absent, the image connection paints them, as it does the rest.
   */
  backgroundConnectionId?: string;
  sceneConnectionId?: string;
  /**
   * #2923: the connection that paints the pictures painted explicit (a story CG or a selfie marked explicit, under
   * Explicit Heat and the Explicit rating; SH/content.ts paintsOnExplicitConnection); absent, scene art's paints them.
   */
  explicitConnectionId?: string;
  rating: ImageRating;
  /** Ask before painting places, story CGs, banner art and first-open item art. Base looks always ask. */
  ask: boolean;
  expressions: boolean;
  expressionsSince?: string;
  /** The Engine image style profile the pictures follow (Settings → Images & videos); absent or "" is the Engine's default. */
  styleProfileId?: string;
  /** The player's own words for how every picture looks (art style, medium); they lead each image prompt. */
  style?: string;
  /**
   * A full-body sprite for each recurring side character (S/story/side-cast.ts), shown while they speak; absent
   * or false: none, and nothing is called or painted for them.
   */
  sideSprites?: boolean;
  /**
   * A known side character's sprite prompt names them with their work (S/prompts.ts lookPrompt); absent or
   * true: named, false: their look alone (for an image service that refuses named characters).
   */
  nameKnownCharacters?: boolean;
  /**
   * #2712: "Use my backgrounds": a place with no picture yet takes the closest background in the Engine's library
   * (S/art/library.ts) and is never painted; absent or false: places are painted as before.
   */
  library?: boolean;
}

/**
 * #3169: the story's animated scenes: one or two big moments of each arc, played as a film made from their key image.
 * They are on only while `enabled` with a video connection and an image connection (SH/content.ts videosOn).
 */
export interface VideoSettings {
  enabled: boolean;
  /** The video connection, or null while none is chosen. */
  connectionId: string | null;
  /** The connection that makes the explicit films (SH/content.ts explicitFilmAllowed); absent, `connectionId`. */
  explicitConnectionId?: string;
  /** The films' own rating, under the pictures' rules: the 18+ gate above SFW, explicit only under Explicit Heat. */
  rating: ImageRating;
  /** The longest film in seconds, FILM_SECONDS_MIN to FILM_SECONDS_MAX; what the connection makes can be less. */
  maxSeconds: number;
  /** The player's own words for how the films look (IMAGE_STYLE_MAX at most); their first picture is painted in it. */
  style?: string;
  /** #3218: false once the player switched End picture off (SH/content.ts endPictureOn). */
  endPicture?: boolean;
}

export type ForgeStepState = "pending" | "running" | "done" | "failed" | "waiting-consent";
/**
 * Step ids: `player-bible` (#2570: the protagonist's bible, in a story begun on 0.54.0 or later), `world-plan`,
 * `bible:<li>`, `paint:<li>`, `paint:player`.
 */
export interface ForgeStep {
  id: string;
  state: ForgeStepState;
  error?: string;
  /** #2594: beside `error` "provider", the connection that failed (a paint step's: the image connection) and why. */
  provider?: OtomeProviderFailure;
  paid?: boolean;
}
export interface ForgeStatus {
  phase: "forging" | "ready";
  steps: ForgeStep[];
}

export type WebStance = "allies" | "uneasy" | "rivals" | "enemies";
export interface WebRow {
  a: LiId;
  b: LiId;
  history: string;
  stance: WebStance;
  debt: string;
  /** Hidden: never in a RunView. */
  secret?: string;
}

/** The kit's normalizeForgeAudio shape (forge-kit audio-settings): the player's audio choices. No credentials. */
export interface AudioSettings {
  tts: boolean;
  otherVoices: boolean;
  /** Kept for the kit's shape; Otome has no combat. */
  combatVoices: boolean;
  generate: boolean;
  /** Generate and retain one theme for each chapter, instead of changing music with every mood. */
  chapterThemes: boolean;
  /** A Music asset folder (including its subfolders), or empty for Engine's mood library. */
  musicFolder: string;
  /** Haptics play in this story (only with explicit Heat; SH/haptics.ts hapticsOn). */
  haptics: boolean;
  /** The Intiface Central address to connect to, or "" for the Engine's own. */
  hapticsUrl: string;
  /**
   * Scenes write bracketed delivery cues ("[hushed whisper]", "[gasps]") into spoken lines for the voice model
   * (Segment.voiced); the reader never shows them.
   */
  emotionCues: boolean;
  /**
   * #2585: scenes may mark a sound in narration in square brackets ("[rain against the window]"); the reader never
   * shows it and plays it as a sound effect (Segment.sound), made on a Music & Sound Effects connection. Needs no voices.
   */
  soundCues: boolean;
  /**
   * The Album → Soundtrack row Home plays instead of its own music: a mood's cue, or a chapter's theme
   * (`chapter-<key>`, its saved track in `homeTrack`); "" plays Home's own.
   */
  homeCue: string;
  homeTrack: SoundtrackTrack | null;
  /** The kit's (Gacha Forge's Home song); Otome chooses with `homeCue`. */
  homeMusic: string;
  audioConnectionId: string;
  muted: boolean;
  musicVolume: number;
  dialogueVolume: number;
  sfxVolume: number;
  autoplayPauseSeconds: number;
}

/** A generated track the client reported (the kit's recordForgeSoundtrack checks it against scope `otome-forge`). */
export interface SoundtrackTrack {
  cue: string;
  connectionId: string;
  tag: string;
  path: string;
}

/** Chapter-owned music is retained independently of the world's bounded mood soundtrack. */
export interface ChapterMusic {
  prompt?: string;
  track?: SoundtrackTrack;
}

/** `world.audio`: the settings, each cue's music brief (P14, English), and the generated tracks. */
export interface WorldAudio extends AudioSettings {
  briefs: Record<string, { fingerprint: string; prompt: string }>;
  tracks: SoundtrackTrack[];
}

/** A place the story has been, painted once (S/art/places.ts); `tags` are English image tags. */
export interface PlaceArt {
  name: string;
  tags: string;
  art?: Paint;
  /** #2147: the painting a chosen Engine background replaced, kept, so it leaves the gallery only with the story. */
  painted?: Paint;
}

/** `${R}:world`. `mystery.truth`, `mystery.pieces` and web secrets never leave the server. */
export interface World {
  version: 1;
  title: string;
  premise: string;
  /** False when the player turned off the central mystery at setup; absent or true keeps it on. */
  centralMystery?: boolean;
  language: string;
  createdAt: string;
  setting: string;
  mystery: { question: string; truth: string; pieces: Record<LiId, { piece: string; reasonToHide: string }> };
  web: WebRow[];
  openingSituation: string;
  /** The player's own instructions for how the story is written (tense, voice, pacing…), whole; "" or absent: none. */
  writingStyle?: string;
  /** The player's own banned phrases as typed (Settings → Content), added to the built-in list; "" or absent: none. */
  bannedPhrases?: string;
  /**
   * #2637: the Engine lorebooks this story uses, in the order picked (setup and Settings → Content); absent or empty:
   * none. Their entries go into the prompts as S/generation.ts readStoryLore reads them.
   */
  lorebookIds?: string[];
  content: ContentSettings;
  images: ImageSettings;
  /** #3169: Settings → Images & videos; absent (a story from before): no animated scenes. */
  videos?: VideoSettings;
  connections: Connections;
  forge: ForgeStatus;
  audio: WorldAudio;
  /** Keyed by S/art/places.ts placeKey(name), which keeps the letters of any script; clients look places up by name. */
  places: Record<string, PlaceArt>;
  /**
   * Settings → Connections (#2044): how many love interests may write to the player first each local day, on their
   * own, each once (SH/home.ts DAILY_MESSAGES_MAX at most); absent or 0: never.
   */
  dailyMessages?: number;
  /** The daily messages' quota and the newest one sent (S/phone/daily.ts); never sent to the client. */
  phoneDaily?: PhoneDaily;
  /**
   * Settings → Connections (#2154): how many times each local day the love interests in the group chat may start
   * squabbling there on their own (DAILY_MESSAGES_MAX at most); absent or 0: never.
   */
  groupSquabbles?: number;
  /** The squabbles' quota and the newest one (S/phone/group.ts), `last.li` the group's; never sent to the client. */
  groupDaily?: PhoneDaily;
  /**
   * Settings → Connections (#2424): how many times each local week (from Monday) a love interest may ask the
   * protagonist on a date on their own, in Messages (SH/home.ts DATE_INVITES_MAX at most); absent or 0: never.
   */
  dateInvites?: number;
  /**
   * #2424: the invitations' quota, as `phoneDaily` with each local week's Monday as its key, `wrote` the love
   * interests who asked that week (S/phone/invite.ts); never sent to the client.
   */
  inviteWeekly?: PhoneDaily;
  /**
   * #2458: Settings → Connections: how many times each local week a friend writes to her first, and how many times one
   * asks her to hang out (DATE_INVITES_MAX at most each); absent or 0: never. Their quotas are kept as `inviteWeekly`.
   */
  friendMessages?: number;
  friendInvites?: number;
  friendWeekly?: PhoneDaily;
  friendInviteWeekly?: PhoneDaily;
  /**
   * #2571: Settings → Connections: how many estimated tokens of each story prompt memory may use, one of SH/memory.ts's
   * sizes; absent: MEMORY_TOKENS_DEFAULT. #2614, #2615: 65% is the story so far, 10% what is recalled by meaning, 25%
   * the small memories (SH/memory.ts memoryBudget).
   */
  memoryTokens?: number;
  /**
   * #2728: Settings → Connections: hand sex scenes to `connections.sex`; absent or false: off. It applies only under NSFW
   * Heat with that connection picked (SH/content.ts sexHandoff).
   */
  sexScenes?: boolean;
}

/**
 * `world.phoneDaily`: per local day ("YYYY-MM-DD"), the attempts spent, when the next may start (epoch ms), and the
 * love interests who wrote first that day.
 */
export interface PhoneDaily {
  days: Record<string, { attempts: number; nextAt?: number; wrote?: LiId[] }>;
  /** The newest daily message: whose thread it landed in, and when. */
  last?: { li: LiId; at: string };
}

/**
 * A complete look won on Wish, in the kit's outfit shape (image-avatar-references, story-expressions-server):
 * `id` is the look's item id, which `wornOutfit` names; `url` is its painted full-body image.
 */
export interface Outfit {
  id: string;
  /** In the world's language. */
  name: string;
  /** English, visual only. */
  outfitLine: string;
  url: string;
  ref?: string;
  at: string;
  /** #2646: false for an alternate form painted without the wearer's base likeness; absent or true keeps likeness. */
  keepLikeness?: boolean;
}

/** P19: what a love interest noticed about the protagonist's new look, one line of 20 words or fewer. */
export interface Noticed {
  li: LiId;
  text: string;
  /** The outfit id she wore when he noticed. */
  look: string;
  at: string;
}

/**
 * #2570: the protagonist's own character bible (never behind a spoiler gate). Once it exists, every prompt reads it
 * instead of the persona's text. Its rules are in SH/player-bible.ts.
 */
export interface PlayerBible {
  /** 18 or older, always. */
  age: number;
  description: string;
  /** How they look, as the story tells it (the world's language). */
  appearance: string;
  personality: string;
  /** 3 to 6 short lines on their nature (introverted or extraverted, guarded or open, …). */
  temperament: string[];
  backstory: string;
  traumas: string[];
  fears: string[];
  strengths: string[];
  flaws: string[];
  likes: string[];
  dislikes: string[];
  goal: string;
  love: { gives: string; wants: string; whenDrawn: string; whenHurt: string; inConflict: string };
  voice: { register: string; tics: string[] };
  /** English, visual-only tags. */
  look: { identityLine: string; outfitLine: string; presentation: Presentation };
  /** NSFW Heat only, in the shape of a love interest's. */
  intimacy?: BibleIntimacy;
}

/**
 * #2570: what the player gave for the protagonist's bible call, kept on the player document only until that call
 * succeeds, so a failed forge step's Retry can run again. It reaches no other prompt and never the run view.
 */
export interface PlayerCreation {
  /** A new protagonist's age, when the player set one (18 or more). */
  age?: number;
  quiz?: McQuizAnswers;
  sheet?: McSheet;
  /** "Kinks and turn-ons", the player's own words: NSFW Heat only. */
  kinks?: string;
}

/**
 * #3137: the player's choice of voice for the protagonist: silence, or a voice of the Engine's voice service. `source`
 * is the service it was picked on (C/lib/audio.ts speechSource): on another one the choice waits and Automatic is used.
 */
export type PlayerVoice = { silent: true } | { id: string; source: string };

/** `${R}:player`: the protagonist, from an Engine persona or (#2570) made new with the quiz and the sheet. */
export interface Player {
  /** "" for a protagonist made new (`origin: "quiz"`): they have no persona. */
  personaId: string;
  name: string;
  pronouns: Pronouns;
  traits: string[];
  goal: string;
  /**
   * The persona's full authored story fields, retained as this protagonist's fallback. Chapter and scene generation
   * refreshes them from the selected persona; image-only appearance overrides are not story facts.
   */
  about?: string;
  /** English, visual-only tags. */
  look: { identityLine: string; outfitLine: string; presentation: Presentation };
  portrait?: string;
  portraitRef?: string;
  art?: Paint;
  /** Her looks from My Wardrobe. */
  outfits: Outfit[];
  /** Free background-cleaned derivatives of retained generated looks; absent on older stories. */
  cutouts?: Record<string, Cutout>;
  /** The look she wears at home (an outfit id); absent wears her base look. */
  wornOutfit?: string;
  /** His line about the look she wears now (P19), or null. */
  noticed: Noticed | null;
  /**
   * #2044: her five chibi stickers' paints (S/art/stickers.ts). Set to {} the first time the phone opens with images
   * on, which starts them; absent: the built-in set only.
   */
  stickers?: Partial<Record<PlayerSticker, Paint>>;
  /** Her Kitty Cards kitten's paint (S/art/kittens.ts), claimed once GET /play is read with images on. */
  kitten?: Paint;
  /** #2570: their own bible; absent until it is written (the persona's text is sent until then). */
  bible?: PlayerBible;
  /** #2570: the player edited the bible. */
  bibleEdited?: boolean;
  /** #2570: how the protagonist was made; absent: from a persona. */
  origin?: "persona" | "quiz";
  /** #2570: see PlayerCreation. */
  creation?: PlayerCreation;
  /** #3137: absent is Automatic: their persona's voice, else the one assigned to their name, else silence. */
  ttsVoice?: PlayerVoice;
}

/** The protagonist as the client sees them: never what the player typed for the bible call (`creation`). */
export type PlayerView = Omit<Player, "creation">;

export type ArcStageKey = "1" | "2" | "3" | "4" | "5" | "6";
export type RevealStage = 2 | 3 | 4 | 5 | 6;
export type ClawCheat = "steady" | "nudge" | "extra" | "freeze" | "calculate";

export interface BibleSecret {
  id: string;
  truth: string;
  tells: string[];
  revealAt: { stage: RevealStage };
}

/**
 * Someone's own tastes in sex and intimacy (#1936), for NSFW stories only: short labels the story draws on now and
 * then, and how they are in every such scene (#3222). They set no limits; the player's content settings decide what a
 * scene may hold.
 */
export interface BibleIntimacy {
  /** What they are into, kinks included. */
  preferences: string[];
  /** Physical traits or moments that draw them. */
  attractions: string[];
  /** #3222: how they are when intimate. Absent until it is written (S/intimacy.ts); "" once the player emptied it. */
  whenIntimate?: string;
}

/**
 * #2646: an alternate form (disguise, transformation, or second form) a love interest can switch into during scenes.
 * `keepLikeness: true` paints with their portrait/card likeness (disguises, masks, horns, wings); `false` paints purely
 * from `visualDescription` (werewolf, beast, or completely different identity).
 */
export interface BibleAlternateForm {
  /** Short name in the world's language. */
  name: string;
  /** English, visual-only description/tags for painting this form. */
  visualDescription: string;
  /** True keeps their base portrait/card likeness; false paints solely from visualDescription. */
  keepLikeness: boolean;
}

/** An LI's hidden character bible (behind the spoiler gate). For a card LI it never contradicts the card. */
export interface Bible {
  /** 18 or older, always. */
  age: number;
  pronouns: Pronouns;
  /** "MM-DD". */
  birthday: string;
  role: string;
  publicFace: string;
  archetype: string;
  subversion: string;
  wound: string;
  ghost: string;
  lie: string;
  want: string;
  need: string;
  fear: string;
  /** 3–5 tells. */
  mask: { presents: string; tells: string[] };
  trueSelf: { is: string; showsWhen: string[] };
  flaws: string[];
  virtues: string[];
  contradictions: string[];
  moralCode: string;
  redLines: string[];
  darkness: { kinds: string[] };
  voice: {
    register: string;
    tics: string[];
    never: string[];
    careLanguage: string;
    angerStyle: string;
    jealousyStyle: string;
  };
  likes: string[];
  dislikes: string[];
  web: Record<LiId, { history: string; stance: string; debt: string; secret?: string }>;
  /** At least one is revealed at stage 4. */
  secrets: BibleSecret[];
  arc: Record<ArcStageKey, { wantsFromHer?: string; seed?: string }>;
  /** English, visual-only tags. */
  look: { identityLine: string; outfitLine: string; presentation: Presentation };
  play: { style: string; cheat: ClawCheat };
  /** Optional (#1936): written for adult NSFW stories only, and added to an older bible only on request. */
  intimacy?: BibleIntimacy;
  /**
   * Optional: one entry per bond rank (11-20), written in one call the first time his finale is read. Past the
   * finale the scene card sends these, up to the rank he stands at, instead of his stage secrets.
   */
  bond?: BibleBond[];
  /** Optional (#2646): a disguise, transformation, or second form this love interest can take in the story. */
  alternateForm?: BibleAlternateForm;
}

/** One bond rank's reveal: what the protagonist learns about him at that rank. */
export interface BibleBond {
  level: number;
  truth: string;
}

/** `${R}:unit:${li}`: the fields the forge kit expects of a character, plus the bible. */
export interface Unit {
  kind: "character";
  id: LiId;
  name: string;
  pronouns: Pronouns;
  source: "card" | "archetype";
  cardId?: string;
  archetype?: string;
  /** The player's notes for an archetype LI (prompt input for the world plan and the bible). */
  notes?: string;
  /** "#rrggbb". */
  accent: string;
  /** Which portrait picker chose `accent` (lib/accent.ts ACCENT_SAMPLER_VERSION); absent means an older one. */
  accentSampler?: number;
  voiceGender: "male" | "female" | "";
  portrait?: string;
  portraitRef?: string;
  art?: Paint;
  identityLine: string;
  outfitLine: string;
  /** His looks from His Wardrobe (the kit reads them as references and as expression bases). */
  outfits: Outfit[];
  /** The look he wears (an outfit id); absent wears his base portrait. */
  wornOutfit?: string;
  /** Kit-owned: the faces painted for each look, keyed by the look's URL. */
  expressions: Record<string, unknown>;
  /** Null until the forge's `bible:<li>` step writes it. */
  bible: Bible | null;
  bibleEdited: boolean;
  createdAt: string;
  /** His pre-written Home lines (P15), written in the background; absent until the first pack lands. */
  lines?: LinePacks;
  /** Home cut-outs, keyed by the look's URL: `ready` carries the cut-out; `failed` means pan over the uncut look. */
  cutouts: Record<string, Cutout>;
  /** Their Claw Machine plush (#1954): the animal that fits them, drawn as SVG in the background; absent until then. */
  plushArt?: PlushArt;
  /** #2138: their Shop figurine's paint (S/art/figurine.ts), claimed once it is bought; absent until then. */
  figurine?: Paint;
  /** #2044: his nine chibi stickers, designed once he reaches level 2 with images on (S/art/stickers.ts). */
  stickers?: StickerSet;
  /** Their Kitty Cards kitten's paint (S/art/kittens.ts), claimed once GET /play is read with images on. */
  kitten?: Paint;
  /**
   * #2458: a friend's bible, for a friend's unit only (`state.friends`); a friend's `bible` stays null, so nothing that
   * means the love interests ever counts them.
   */
  friend?: FriendBible;
}

/**
 * A love interest's stickers: `set[i]` unlocks at affection level i + 2 (SH/stickers.ts), and `art` holds the paint of
 * each emotion owed so far. `emotion` is one lowercase English word, `label` is in the world's language and `look` is
 * English, visual only.
 */
export interface StickerSet {
  set: Array<{ emotion: string; label: string; look: string }>;
  at: string;
  art: Record<string, Paint>;
}

/**
 * A sticker the player has (GET /runs/:run, S/art/stickers.ts stickerBook): the protagonist's five, then each love
 * interest's painted ones in level order. `name` is its prompt name (mari_laugh). The protagonist's have no `label`
 * (the client labels them) and no `url` until painted (the built-in set shows instead).
 */
export interface StickerView {
  id: string;
  owner: "you" | LiId;
  emotion: string;
  name: string;
  label?: string;
  level?: number;
  url?: string;
}

/** A love interest's own plush: the animal (English, one or two words) and its sanitized SVG (S/art/plush-svg.ts). */
export interface PlushArt {
  animal: string;
  svg: string;
  at: string;
}

// Home: line packs, the message of the day, and what Home shows

/**
 * Tap lines: three per zone and time of day. A pack written before 0.14.0 holds no cheek (#2152), and only a pack
 * written under NSFW Heat holds crotch.
 */
export type TapLines = Record<"head" | "hand" | "heart", Record<TimeOfDay, string[]>> &
  Partial<Record<"cheek" | "crotch", Record<TimeOfDay, string[]>>>;

/** One stage's lines (P15): taps, the lines for too many pokes, and the cold lines a rupture shows instead. */
export interface StageLines {
  stage: number;
  tap: TapLines;
  annoyed: string[];
  cold: string[];
  at: string;
  /**
   * #2152: the content it was written under (S/home/lines.ts contentStamp): absent or "home" for the SFW `home`
   * contract, else "nsfw:" and a hash of the settings it was written for.
   */
  contract?: string;
  /** #2152: the face he shows when touched in each zone at this stage. */
  faces?: Partial<Record<TapZone, Face>>;
}

export type ClawLines = Record<ClawLineKind, string[]>;
export type KittyLines = Record<KittyLineKind, string[]>;
export type PinballLines = Record<PinballLineKind, string[]>;
export type CookLines = Record<CookLineKind, string[]>;

/**
 * Lines written with his first stage pack: generic rough-day comfort, the Claw Machine's, Kitty Cards', Pinball's and
 * Cook together's.
 */
export interface FixedLines {
  comfort: string[];
  claw: ClawLines;
  /** Absent in a pack written before Kitty Cards (the client plays the catalog's fallback lines). */
  kitty?: KittyLines;
  /** Absent in a pack written before Pinball's lines (the client plays the catalog's). */
  pinball?: PinballLines;
  /** #2722: absent in a pack written before Cook together's lines (the client plays the catalog's). */
  cook?: CookLines;
  at: string;
  /** #2152: the content it was written under, as StageLines.contract; its claw lines serve by the same rule. */
  contract?: string;
}

export interface LinePacks {
  stages: Partial<Record<ArcStageKey, StageLines>>;
  fixed: FixedLines | null;
}

/** GET /runs/:run/lis/:li/lines. During a rupture only `cold` is his to say: `tap` is null and `annoyed` empty. */
export interface LinesView {
  /** True once the pack for his current stage exists; until then the nearest stage's pack, or none (catalog lines). */
  ready: boolean;
  stage: number;
  rupture: boolean;
  tap: TapLines | null;
  /** #2152: the face each zone's touch brings (empty during a rupture, or for a pack without them). */
  faces: Partial<Record<TapZone, Face>>;
  annoyed: string[];
  cold: string[];
  /** Empty until his fixed lines exist (Rough day then uses the catalog's comfort lines). */
  comfort: string[];
  /** Null until his fixed lines exist, or while they were written under NSFW settings the world has left (#2152). */
  claw: ClawLines | null;
}

/** The message of the day's mood chip: one word, and a reason of four words or fewer. */
export interface NoteMood {
  word: string;
  reason: string;
}

/** `${R}:note:${dayKey}:${li}`: one love interest's message of the day (never a care note). */
export interface Note {
  li: LiId;
  /** The local day it was written for, "YYYY-MM-DD" in the request's time zone. */
  dayKey: string;
  text: string;
  /** The face it is written with; "" for his plain look. */
  face: Face | "";
  mood: NoteMood;
  /**
   * Written while a rupture stood between them. A note whose `curt` no longer matches (a rupture opened or was repaired
   * since) is stale: Home shows none and the next request writes the day's note again.
   */
  curt: boolean;
  at: string;
  connectionId: string;
  model: string;
}

export type NoteView = Omit<Note, "connectionId" | "model">;

export type HomeShow = "him" | "me";

/** `state.home`: who Home shows. `li` null means the first love interest in cast order. */
export interface HomeState {
  li: LiId | null;
  show: HomeShow;
}

/**
 * #2127: Your thoughts… on Home, what the player wrote the protagonist is thinking, feeling or planning after what
 * happened lately (trimmed, 1 to THOUGHTS_MAX characters), and when it was sent (an ISO time).
 */
export interface PlayerThoughts {
  text: string;
  at: string;
}

/**
 * What Home stands up: `look` is his worn look ("him") or the protagonist's ("me"): a painted full-body `look`, or the
 * persona's `avatar`. Null shows initials on a gradient. `cutoutState` "pending" means a cut-out is on its way (ask
 * again later); "uncut" means none will come, so Home pans slowly over the uncut image.
 */
export interface HomeLook {
  url: string;
  source: "look" | "avatar";
  cutout?: string;
  cutoutState: "ready" | "pending" | "uncut";
}

/** GET /runs/:run/home */
export interface HomeView {
  /** The love interest Home is about (state.home.li, else the first in cast order); null with no cast. */
  li: LiId | null;
  show: HomeShow;
  /** Today's note from `li`, or null until POST .../home/note writes it. */
  note: NoteView | null;
  look: HomeLook | null;
  /**
   * His ready faces for the worn look (painted in the background), each with its cut-out once ready and the
   * cut-out's state, as the look's: Home asks again while one is "pending".
   */
  faces: Partial<Record<Face, { url: string; cutout?: string; cutoutState: HomeLook["cutoutState"] }>>;
  /**
   * L0: his newest unlocked CG (a story CG once seen, a pair portrait, an owned Memory's CG: the Album's), else the
   * newest painted place; null shows the gradient alone.
   */
  backdrop: { url: string; kind: "cg" | "place" } | null;
  /** #2087: the newest Photo Shoot photo with `li`, taped into his note; null for none. */
  photo: { url: string; at: string } | null;
  lines: { ready: boolean };
  /** A rupture stands between him and the protagonist: the note is curt and Home shows his cold lines. */
  rupture: boolean;
  /** Replies waiting unread across every phone thread. */
  unread: number;
  /** What a love interest said on noticing the look she wears now (P19), shown under her look on Me. */
  noticed: Noticed | null;
  /** A love interest is noticing her new look right now: Home asks again until the line lands. */
  noticing: boolean;
  /**
   * #2128: each figurine bought in the Shop, in cast order, once it is painted or while it paints (#2138); they stand
   * in L0.
   */
  figurines?: Array<FigurinePicture & { li: LiId }>;
  /** #2127: Your thoughts… waiting for the next main chapter, or null. */
  thoughts: PlayerThoughts | null;
  /** #2153: love interests whose birthday can be celebrated now and is not yet; absent for none. */
  celebrate?: LiId[];
  /** Player birthday scenes already opened, including previous years. The saved date stays on the device. */
  playerBirthdays?: Array<{ key: string; year: number; completed: boolean }>;
}

/** POST /runs/:run/home/player-birthday {li}. Reopening a scene keeps the original lead. */
export interface PlayerBirthdayResult {
  key: string;
  resumed: boolean;
  li: LiId;
}

// Phone: one private thread per love interest. S/phone/chat.ts reads and writes these shapes.

export interface PhoneMessage {
  /** `m-<time base36>-<8 hex>`, or the client's own id for the player's message. */
  id: string;
  who: "player" | "li";
  /** "" for a sticker on its own. */
  text: string;
  /**
   * A sticker id (SH/stickers.ts: `you:laugh`, `li-kai-ab12:smug`), or, in messages saved before #2044, one of his
   * faces.
   */
  sticker?: Face | string;
  /** ISO time it was saved. */
  at: string;
  /** The note of the day this message replies to (Reply on Home). */
  quote?: string;
  /** #2154: in the group chat, the love interest who sent it (absent: the speaker is unknown). */
  li?: LiId;
  /**
   * #2156: his invitation to clear the air, on his last message of a reply while she is upset with him: waiting for her
   * Accept or Decline, or what became of it (lapsed when she took it back first).
   */
  /**
   * #2303: an accepted invitation names the scene it opened. #2424: `kind` "date" is his invitation on a date of his
   * own choosing (S/phone/invite.ts), accepted from its date's looks step (POST /runs/:run/dates/invited), and its
   * `scene` is that date's chapter; absent, it is the invitation to clear the air.
   */
  /** #2458: `kind` "hangout" is a friend asking her to hang out. */
  invite?: { status: PhoneInviteStatus; scene?: string; kind?: "date" | "hangout" };
  /** His message drives the toys while he holds the remote (SH/haptics.ts); it loops until his next cue. */
  haptic?: HapticCue[];
  /**
   * #2504: the selfie he sent with this message ([selfie: …] in his own thread): what it shows (English, "" for a plain
   * one), `explicit` when he sent it as [explicit selfie: …], and its picture once painted (S/phone/selfie.ts).
   */
  selfie?: { brief: string; explicit?: true; art?: Paint };
}

export type PhoneInviteStatus = "pending" | "accepted" | "declined" | "lapsed";

/** A closed conversation: messages `start`..`start + count - 1`, and what he remembers of it. */
export interface PhoneSession {
  start: number;
  count: number;
  memory: { text: string; quote: string };
  closedAt: string;
  /**
   * His name when it closed, so a later rename does not rewrite the memory's title; in the group chat, its members'
   * names.
   */
  name?: string;
  /** #2154: in the group chat, the love interests in it when it closed: only they recall it. */
  members?: LiId[];
  /** The affection its close earned; absent when it earned none. */
  affection?: number;
}

/**
 * Close and remember in the background (S/phone/memory.ts). The open conversation, messages `start` to
 * `end - 1`, has been remembered since `at`, or (`error`) its summary failed and the conversation stays open. `tries`
 * counts the summaries started, each saved before its call; `day` is the player's local date when the close was
 * accepted. Its affection counts on that day, or on a newer day's tally if one has started by the time it lands.
 */
export interface PhoneClosing {
  start: number;
  end: number;
  at: string;
  tries: number;
  day: string;
  /** The group chat's members when it was accepted: the summary and the session keep them (S/phone/group.ts). */
  members?: LiId[];
  /** Why it failed: the route error's code, or "stopped" when restarts interrupted it. */
  error?: string;
}

/**
 * What a thread's list row and its history page say of Close and remember: `closing` while it remembers (or,
 * with `error`, once it failed), and `remembered`, the newest closed conversation, so the page that sent a close can
 * tell it landed and what it earned.
 */
export interface PhoneCloseView {
  closing?: Pick<PhoneClosing, "error">;
  remembered?: Pick<PhoneSession, "start" | "affection">;
}

/** `${R}:chat:${li}`, and the group chat's `${R}:chat:group` (#2154, li "group"). */
export interface PhoneThread {
  version: 1;
  li: LiId;
  messages: PhoneMessage[];
  sessions: PhoneSession[];
  seenAt: string | null;
  closing?: PhoneClosing;
}

/** GET /runs/:run/phone */
export interface PhoneListView {
  threads: Array<{ li: LiId; last: PhoneMessage | null; unread: number; busy: boolean } & PhoneCloseView>;
  /** #2154: the group chat, with its members in cast order; null until two love interests are met. */
  group: ({ members: LiId[]; last: PhoneMessage | null; unread: number; busy: boolean } & PhoneCloseView) | null;
}

/**
 * POST /runs/:run/phone/due {open?} (S/phone/daily.ts): what the daily-message heartbeat did, and the newest daily
 * message, so the client reads the phone again when it changes.
 */
export interface PhoneDueResult {
  status: "disabled" | "no-connection" | "busy" | "no-eligible" | "quota" | "scheduled" | "waiting" | "queued";
  latest: { li: LiId; at: string } | null;
  /** #2154: the group chat's squabbles (S/phone/group.ts), the same way; `latest` is the newest squabble's. */
  group?: { status: PhoneDueResult["status"]; latest: { li: LiId; at: string } | null };
  /** #2424: the date invitations (S/phone/invite.ts), the same way; `latest` is the newest invitation's. */
  invite?: { status: PhoneDueResult["status"]; latest: { li: LiId; at: string } | null };
  /** #2458: her friends' messages and hangout invitations (S/phone/friends.ts), the same way. */
  friend?: { status: PhoneDueResult["status"]; latest: { li: LiId; at: string } | null };
  hangout?: { status: PhoneDueResult["status"]; latest: { li: LiId; at: string } | null };
}

/** GET /runs/:run/phone/:li?page= : the kit's forgeChatHistoryPage, plus what the thread screen shows around it. */
export interface PhoneHistoryPage extends PhoneCloseView {
  /** This page, oldest first; `archived` marks the messages of closed conversations. */
  messages: Array<PhoneMessage & { archived: boolean }>;
  /** 1 is the newest page. */
  page: number;
  pages: number;
  /** The thread-wide index of this page's first message (session `start`s count from it). */
  from: number;
  /** How many conversations are closed. */
  past: number;
  /** Messages in the open conversation. */
  activeCount: number;
  /** His reply (or a close) is being written right now. */
  busy: boolean;
  /** The protagonist's last message is still waiting for a reply: offer Retry. */
  retry: boolean;
  sessions: PhoneSession[];
  seenAt: string | null;
  /** #2154: in the group chat, its members now, in cast order. */
  members?: LiId[];
}

/** POST .../send */
export interface PhoneSendResult {
  /** What this request added or found: the player's message (when it was new or named by `id`), then his reply. */
  messages: PhoneMessage[];
  /** #2424: the love interests what she wrote hurt, as the reply said (their affection may have fallen); absent: none. */
  hurt?: LiId[];
  /**
   * #2424: those of them whose grievance with her (#2156) the hurt opened: they need space until she makes it right in
   * Routes. Absent when it opened none.
   */
  held?: LiId[];
}

/**
 * POST .../close: the close was accepted and is being remembered in the background (`remembering`, with the
 * `start` its session will have), or, with nothing open, it already landed and this is its memory again, earning nothing.
 */
export type PhoneCloseResult = { remembering: true; start: number } | { memory: PhoneSession["memory"] };

// Remind Me and the caring message. Tracker data never reaches a server document: the client works out
// today's state (C/lib/cycle.ts) and sends at most its one templated line.

/**
 * GET /runs/:run/calendar: the story's days. `md` is "MM-DD", every year; `day` is a local date ("YYYY-MM-DD").
 * Anniversaries are the world's first day and the Love Timeline's firsts (each stage reached, each `first-<what>`; its
 * Snapshots and couple sets stay in the Album); `label` is shown as written (story text) and `year`, when given, is
 * the year it happened (none is drawn before it).
 */
export interface CalendarView {
  birthdays: Array<{ li: LiId; md: string }>;
  anniversaries: Array<{ md: string; label: string; li?: LiId; year?: number }>;
  /** Wish banners' last days; empty before any banner exists. */
  bannerEnds: Array<{ day: string; banner: string }>;
  /** #2153: the birthdays that can be celebrated now, a scene started and not yet read included; absent for none. */
  celebrate?: BirthdayOffer[];
}

/**
 * POST /runs/:run/care-note {li, careLine?}. `careLine` is one of C/lib/cycle.ts careLines, exactly; without it, with
 * no bible yet, or when the model call fails, the server answers from their comfort lines (`note` null while those
 * aren't written yet: the client shows one of the catalog's). Nothing is stored (Cache-Control: no-store).
 */
export interface CareNoteResult {
  note: string | null;
  source: "model" | "pool";
}

// State (with angst, ledgers and reading progress). Trust and tension are never shown to the player.

export type GrievanceSeverity = "minor" | "major" | "rupture";
export type GrievanceStatus = "open" | "addressed" | "forgiven" | "festering";

/** A hurt between a love interest and the protagonist, either way round. Never closes in the beat that opened it. */
export interface Grievance {
  id: string;
  li: LiId;
  /** Who holds it: the love interest against her, or the protagonist against him. */
  by: "li" | "protagonist";
  text: string;
  severity: GrievanceSeverity;
  /** `${chapterKey}/${beatIndex}`: where it was opened. */
  opened: string;
  status: GrievanceStatus;
  /** #2156: the key of the chapter whose resolve closed it: a repair pays its clearing only for its own closing. */
  closedBy?: string;
}

/** How far trust and tension moved in one chapter, and in its beat `beat.i` (the per-beat cap). */
export interface ChapterShift {
  trust: number;
  tension: number;
  beat?: { i: number; trust: number; tension: number };
}

/** One love interest's progress and the state of things between him and the protagonist. */
export interface LiState {
  /** Affection points may fall within the reached level. Level: shared/economy.ts levelOf (200 points to level 2, 50 more for each after). */
  points: number;
  stage: number;
  /** −3..+3, starting at 0; moved only by first-play choices, capped per beat and per chapter. */
  trust: number;
  /** 0..3, starting at 0. */
  tension: number;
  /** Per unfinished chapter key, how far trust and tension moved in it (the per-chapter cap); let go once it is done. */
  chapterDelta: Record<string, ChapterShift>;
  grievances: Grievance[];
  /**
   * An open rupture shuts his gates until a repair scene. Nothing unlocked is taken back. #2156: one he holds is his
   * grievance with her; `space` counts the main chapters read to the end since it began (the chapter it opened in
   * aside), and his repair waits for GRIEVANCE_SPACE_CHAPTERS of them. A rupture saved without it (from before #2156,
   * or one still owed that it moved to) has its space waived.
   */
  rupture: { grievanceId: string; since: string; space?: number; helper?: LiId } | null;
  /** #2156: the story arc his last grievance with her opened in (0 before arcs), so at most one opens an arc; null for none. */
  grievanceArc: number | null;
  /**
   * #2156: the protagonist told him she is upset with him (Routes), since when; null while she isn't. He knows it in
   * his messages and in the story's scenes; it clears when she takes it back or accepts his invitation to clear the air.
   */
  upset: { since: string } | null;
  /**
   * #2156: when she accepted his invitation to clear the air; null again once its scene is read to its end (#2303:
   * the scene is its own, SH/dates.ts clearAirSceneKey; it was a Date Night evening before).
   */
  asked: string | null;
  /** What the protagonist has told him (he may know it; scene cards carry it). `ref` is `${key}/${i}`. */
  disclosures: Array<{ text: string; at: string; ref: string }>;
  /** Private to this run and love interest. A fact is a fingerprint of a sentence in the protagonist's bible. */
  learned?: Array<{ fact: string; proof: string; via: "told" | "learned"; ref: string; at: string }>;
  /** Ids of his bible secrets the protagonist has learned. */
  revealed: string[];
  /** The main chapter number he last led, or null if he never has. */
  lastLead: number | null;
  /** The kinds of angst planted for him, newest last (a new conflict never repeats his last two). */
  angst: string[];
  /** Dated firsts for the Love Timeline: first-kind → ISO time. */
  firsts: Record<string, string>;
  /**
   * Their romantic firsts with the protagonist: null until it happens, then the one sentence
   * a chapter's summary wrote about how and in which chapter it happened. Set once and never overwritten (S/memory).
   */
  firstKiss: string | null;
  firstTime: string | null;
  firstConfession: string | null;
  /** #3227: the day they married, kept as the romantic firsts are. */
  wedding: string | null;
  /** #3227: their children with the protagonist, born or adopted, in the order recorded (S/memory). Absent: none. */
  children?: Child[];
  /** Indexes into his bible's `mask.tells` the protagonist has learned to read (Read Him). */
  tellsLearned: number[];
  /**
   * What they have come to know about the protagonist (Read Me, #1945), newest last: theirs alone. Only prompts about
   * them carry it (S/prompts.ts knowsAboutYou); the player reads, rewrites and deletes it.
   */
  known: NotebookEntry[];
  /**
   * #2155: the big moment of each story arc his side may retell, one per arc (the newest replaces it until his side of
   * that arc is written). Never sent to the client.
   */
  hisSide: HisSideNote[];
  /**
   * #2504: what he wrote down to remember about the protagonist in his Messages thread ([note: …]), word for word,
   * newest last, at most 3 (a new one replaces the oldest). Only prompts about him carry it (S/prompts.ts
   * knowsAboutYou); never sent to the client. Absent: none.
   */
  notes?: Array<{ text: string; at: string }>;
}

/** #3227: a child of a love interest and the protagonist: a name, and one sentence on who they are and how they came. */
export interface Child {
  name: string;
  line: string;
}

/**
 * #2155: a big moment his side may retell. `ref` is `${key}/${i}`, the beat it happened in. The rest is how things
 * stood once it had landed, so his side is told at that moment (S/story/his-side.ts stateAtMoment): his stage, trust
 * and tension, the ids of the grievances open then, the rupture standing then, and when (`at`) it was noted.
 */
export interface HisSideNote {
  arc: number;
  ref: string;
  moment: HisSideMoment;
  stage: number;
  trust: number;
  tension: number;
  open: string[];
  rupture: LiState["rupture"];
  at: string;
}

/** A chapter's reading progress. `applied` holds `${i}/${choiceId}` for every pick whose effects reached the state. */
export interface ChapterProgress {
  /** Beats read to the end, in order: beat `beatsRead` is the one being read. */
  beatsRead: number;
  /** When the last node was read, or null. */
  completed: string | null;
  applied: string[];
}

export type ConflictAction = "plant" | "escalate" | "complicate" | "resolve";
export type ConflictStatus = "open" | "resolved";

/** Counted, never guessed: what the story has spent, what is still owed, and where each absent LI is. */
export interface Ledgers {
  relationship: Array<{ key: string; li: LiId; line: string }>;
  /**
   * `chapter`: the main chapter number it was planted in; `key`: the chapter it was planted in (absent on rows saved
   * before the planner kept it, which are read as shared).
   */
  conflicts: Array<{ id: string; li: LiId; type: string; status: ConflictStatus; chapter: number; key?: string }>;
  offscreen: Array<{ key: string; li: LiId; line: string }>;
  /**
   * #2673: the promises and plans between a love interest and the protagonist that chapter summaries recorded
   * (S/memory/memory.ts): `id` p1, p2, … given by code and never reused, `key` the chapter it was made in and
   * `chapter` the main chapter number "since chapter N" names, as a conflict's. A state saved before it reads [].
   */
  promises: Array<{
    id: string;
    li: LiId;
    line: string;
    key: string;
    chapter: number;
    status: PromiseStatus;
    /** A private correction or pin in Memories, discarded once the promise closes. */
    journal?: { text: string; pinned: boolean };
  }>;
}

/** #2673: a recorded promise or plan, open until a later chapter's summary says it was kept or broken. */
export type PromiseStatus = "open" | "kept" | "broken";

export interface TimelineEntry {
  at: string;
  li: LiId;
  kind: string;
  text: string;
  ref?: string;
}

export interface Favorite {
  at: string;
  li?: LiId;
  text: string;
  /**
   * The line: `${chapterKey}/${beatIndex}r${rewrites}/${segmentIndex}`, then `:${optionId}+n` for a picked option's
   * lines (C/hooks/use-reader.ts).
   */
  ref: string;
  /** The line with its Emotion cues, as the reader voiced it (Segment.voiced); absent when it had none. */
  voiced?: string;
}

/** A story CG the player has seen (unlocked only by POST /runs/:run/art/cg/seen). `key` is `${chapterKey}/${i}`. */
export interface AlbumCg {
  key: string;
  url: string;
  ref: string;
  at: string;
  li?: LiId;
  /** #3169: the film made from it, once it is ready. */
  film?: { url: string; seconds: number };
}

/** `${R}:state`. Later milestones add fields with defaults. */
export interface RunState {
  /** Player memories and changes to inferred memories. Empty text hides the original entry. */
  relationshipEdits?: RelationshipMemory[];
  version: 1;
  wallet: { starlight: number };
  lis: Record<LiId, LiState>;
  /** Today's capped earnings, keyed by the request's local day. Story earnings and a date's affection are uncapped. */
  daily: { dayKey: string; starlight: number; affection: Record<LiId, number> };
  chapters: Record<string, ChapterProgress>;
  ledgers: Ledgers;
  timeline: TimelineEntry[];
  favorites: Favorite[];
  /** Who Home shows. */
  home: HomeState;
  /** The CGs unlocked once seen. */
  album: { cgs: AlbumCg[] };
  /** Each banner kind's pity (GF's counter names), carried over from banner to banner and shared by Echoes. */
  pity: Record<BannerKind, PityCounter>;
  /**
   * What the player owns. The item ids, in the order won, and when each was won (an ISO time, by item id). The
   * plush shelf, prize id → how many (SH/claw.ts). #2128: the Shop's gifts, gift id → how many (SH/shop.ts), and the
   * figurines bought, love interest → when.
   */
  owned: {
    items: string[];
    at: Record<string, string>;
    /** The items won from Wish not looked at yet, in the order won (S/routes/items.ts `seen` lets one go). */
    unseen: string[];
    plush: Record<string, number>;
    gifts: Partial<Record<GiftId, number>>;
    figurines: Record<LiId, string>;
  };
  /**
   * The love interests whose Memory Selector (affection 10) has been used, each with the Memory it claimed (`true`:
   * an early claim that did not record which).
   */
  selector: Record<LiId, string | true>;
  /** The newest pulls by request id, so a retried pull answers with the same results and charges once. */
  pulls: WishPullRecord[];
  /** #2128: the newest Shop purchases by request id, so a retried purchase charges once. */
  purchases: ShopPurchaseRecord[];
  /** Each LI's newest finished Claw Machine rounds: a repeated finish is answered from here; each is his memory. */
  claw: { rounds: ClawRound[] };
  /** Each LI's newest finished Kitty Cards games, kept as the Claw's rounds are. */
  kitty: { rounds: KittyRound[] };
  /** Pinball's kept games, the best scores and the painted table; absent in a state saved before it. */
  pinball?: PinballState;
  /** The newest paid Read Him sets: the finish's once-only mark, in the same write as its pay. */
  readHim: { paid: ReadHimPaid[] };
  /** The newest paid Read Me sets (#1945): the once-only mark of the write that paid them and filled the notebook. */
  readMe: { paid: ReadMePaid[] };
  /** The newest paid Tarot night readings (#2151): the once-only mark of the write that paid them. */
  tarot: { paid: TarotPaid[] };
  /**
   * #2127: Your thoughts… on Home, waiting for the next main chapter: its plan reads them and lets them go in the write
   * that registers it (S/story/chapters.ts). Null while none wait.
   */
  thoughts: PlayerThoughts | null;
  /** #2458: her friends, in the order they joined (their units are `${R}:unit:<id>`, with `friend` and no bible). */
  friends: Record<LiId, FriendState>;
  /** #2459: when the finale was read to its end (every grievance then settled). Null until then. */
  finale: { at: string } | null;
  /** #2459: when the epilogue was read to its end: the story has ended and only opens to look at. Null until then. */
  ended: { at: string } | null;
  /**
   * Set when the story is set up (POST /runs), from 0.51.0 on: its Wish and Games start locked in the menu
   * (RunView `locked`, S/schemas/state.ts runLocks). Absent from every story begun before, which is never locked.
   */
  gated?: true;
  /**
   * #2542: her own home (SH/hearth.ts): its design, the pieces bought, the painted room, the letters opened, the
   * newest Cook together rounds and the home scenes started. Absent until something of it is saved.
   */
  hearth?: HearthState;
  /**
   * #2933: the dates she planned herself, as `world.inviteWeekly` keeps his invitations: this local week's Monday as its
   * key, `wrote` the love interests she took on one that week (each once a week), `attempts` how many she planned.
   * Absent until she plans one; never sent to the client (GET /runs/:run/dates gives who is `free`).
   */
  plannedWeekly?: PhoneDaily;
  /**
   * #3227: the weddings and children of the chapters read before summaries recorded them have been looked for, or there
   * was no such chapter (S/story/catch-up.ts). Absent until then.
   */
  familyRead?: true;
}

/** One Shop purchase as the state keeps it (S/routes/shop.ts): what it bought, a gift id or `figurine:<li>`. */
export interface ShopPurchaseRecord {
  id: string;
  what: string;
  at: string;
}

/** One pull as the state keeps it (S/wish/pull.ts), for answering a retried request. */
export interface WishPullRecord {
  id: string;
  banner: string;
  at: string;
  results: Array<{ item: string; rarity: Rarity; isNew: boolean; refund: number }>;
}

// Story: chapters, beats, choices. Chapter keys: `main-<n>`, `route-<li>-<stage>`, `repair-<li>-<n>`,
// `story-<itemId>`, `prestige-<li>-<n>` (#2025), `date-<n>`.

export type ChapterKind = "prologue" | "main" | "route" | "repair" | "story" | "date";
/** `confrontation` and `closer` (#1938) are a chapter's climax: a main chapter has exactly one of them. */
export type NodeKind = "beat" | "moment" | "confrontation" | "closer";
/** A moment node's framing: reading his face, a phone call, a date gone wrong. Written as a beat. */
export type MomentKind = "read-him" | "call" | "date";

export interface ChapterNode {
  i: number;
  kind: NodeKind;
  moment?: MomentKind;
  /** What happens in this node, for the narrator (hidden from the client). */
  guide: string;
  /** The love interests present. */
  cast: LiId[];
  place?: string;
  /** This node may carry one key image (a brief is stored and painted). */
  cg?: boolean;
  /** A stage-gate node (route chapters): the last node; reading it to its end moves his stage. */
  gate?: boolean;
  /** Grievance ids this node may resolve. */
  resolves?: string[];
  /** Bible secret ids the protagonist learns in this node (a route chapter's gate, hidden from the client). */
  reveals?: string[];
  /** This node carries the story arc's scheduled reveal (hidden from the client). */
  reveal?: { kind: "piece"; li: LiId } | { kind: "truth" };
  /** This node carries the arc's big event, on the arc's last chapter (hidden from the client). */
  arcEvent?: true;
  /** #3169: this node carries the chapter's animated scene, so it always has a key image (hidden from the client). */
  animated?: true;
  /**
   * #2046: a side-with scene. The love interests in it disagree, and one small choice lets the protagonist back one of
   * them (a main chapter's beat node with two to four of them, S/story/chapters.ts; hidden from the client).
   */
  sideWith?: true;
  /** The chapter's last node may close on the arc's judgment (#2047), never knowing which answer is true (hidden). */
  judgment?: ArcJudgment;
  /** The chapter's last node ends on the arc's riddle (S/story/chapters.ts riddleChapter). */
  riddle?: true;
  /**
   * #2728: this node reaches sex, so the sex scene connection writes it (S/story/beats.ts); planned only while the
   * hand-off is on (SH/content.ts sexHandoff). Hidden from the client.
   */
  sex?: true;
  /** An Explicit scene planned for Story. Hidden from the client. This cue triggers no hand-off or image request. */
  intimate?: true;
}

/** A question the protagonist may answer wrong (#2047), and its plausible answers, the true one among them, unmarked. */
export interface ArcJudgment {
  question: string;
  answers: string[];
}

/** What the planner wrote for the ledgers; saved to the state when the chapter's last node is read. */
export interface ChapterLedger {
  relationship: Array<{ li: LiId; line: string }>;
  conflict: Array<{ id: string; li: LiId; type: string; action: ConflictAction }>;
  offscreen: Array<{ li: LiId; line: string }>;
}

/**
 * A chapter's story context as its plan or first scene read it (Chapter.context): the parts the kit's memory
 * context is rendered from (@forge-kit/story-memory-fit.mjs forgeMemoryContext), so every scene rebuilds the same one.
 */
export interface ChapterContext {
  overview: string;
  details: Array<{ kind: string; title: string; content: string }>;
  prefix: string;
  fate: string;
  optional: string[];
  /**
   * The timeline's form (S/memory/timeline.ts OVERVIEW_STYLE) it was read from, once that timeline was whole (no
   * rebuild under way, every read made). Absent on one saved before, or meanwhile: the chapter's next scene after the
   * rebuild replaces it once (S/story/beats.ts).
   */
  form?: number;
  /**
   * #2614: the memory size (World.memoryTokens) it was read at; absent on one saved before, read as the default. One
   * read at a larger size than the run's now is replaced once, as a `form` is (S/story/beats.ts).
   */
  memoryTokens?: number;
}

/** `${R}:chapter:${key}`: a chapter's plan. */
export interface Chapter {
  key: string;
  kind: ChapterKind;
  /** Main chapters are numbered from 1. */
  number?: number;
  /** The love interest a route, repair or story chapter belongs to. */
  li?: LiId;
  /** A route chapter: the stage its gate moves him to. */
  stage?: number;
  /** A repair chapter: the rupture grievance its last node resolves (hidden from the client). */
  grievance?: string;
  /** Empty for chapters without a love interest as lead, including a main chapter led by the protagonist. */
  lead: LiId;
  foil?: LiId;
  /** The story arc this main chapter belongs to (#1983); absent before arcs existed. */
  arc?: number;
  title: string;
  /** Content tags shown before a dark chapter: LimitIds plus jealousy, grief, possessiveness, betrayal, violence. */
  tags: string[];
  /** One or two lines on what the chapter is about, without its turns (shown to the player). */
  summary: string;
  nodes: ChapterNode[];
  ledger: ChapterLedger;
  plannedAt: string;
  connectionId: string;
  music?: ChapterMusic;
  /** A Memory's Character Story: the line its card voices, kept with the chapter so the item is always given it. */
  voicedLine?: string;
  /** A date's own plan (SH/dates.ts); hidden from the chapter view. */
  date?: DatePlan;
  /**
   * An extra story (#2025, kind "story", key `prestige-<li>-<n>`): imagined together for fun, never canon. Its kind and
   * premise frame every node.
   */
  prestige?: { kind: PrestigeKind; premise: string };
  /**
   * A bond story (kind "story", key `story-bond-<li>-<level>`): the rank it opens, and the reveal it is written
   * around (hidden from the client, which reads the reveal from the bible once it is due).
   */
  bond?: { rank: number; reveal: string };
  /**
   * #2127: a main chapter's copy of the Your thoughts… its plan read, so each of its scenes carries them too (hidden
   * from the client).
   */
  thoughts?: string;
  /**
   * #2503: a main chapter's questions about the protagonist from its plan, each with the node that first needs the
   * answer. No scene of the chapter is written until the player has answered them, and each answer reaches only that
   * node's scene.
   */
  questions?: Array<{ node: number; question: string; answer?: string; answeredAt?: string }>;
  /**
   * #2153: the Shop gift given in a birthday scene (`story-birthday-<li>-<year>`), spent when it was celebrated; its
   * affection is paid when the scene is read to its end (hidden from the client).
   */
  gift?: GiftId;
  /**
   * #2155: his side (kind "story", key `side-<li>-<arc>`): the moment it tells again from his point of view (hidden from
   * the client).
   */
  hisSide?: HisSideNote;
  /**
   * #2458: a friend's own story (kind "story"): its kind, the friends in it (by id; the first is the one it is about),
   * a rank story's level, and the place a hangout was asked for. Shown to the client, which names the chapter by it.
   */
  friendStory?: {
    kind: FriendStoryKind;
    friends: LiId[];
    level?: number;
    place?: string;
    /** A rank-5 finale's look the friend picked out for her (her reward; outfitLine is English image tags). */
    look?: { name: string; outfitLine: string };
    /** #2509: a hangout's look she was dressed in for it (BASE_LOOK or one of her looks), never worn at home. */
    herLook?: string;
    /** The message being accepted. Until confirmed, only the matching accepted invitation can open this chapter. */
    pendingInvite?: string;
    /** A hangout's memento: its English picture brief, and its paint once she asked for it (POST .../memento). */
    memento?: { brief: string; art?: Paint };
  };
  /** #2459: the story's finale (a main chapter) or its epilogue (kind "story", key `story-epilogue`). */
  ending?: "finale" | "epilogue";
  /**
   * #2542: a home scene (kind "story", key `story-home-<li>-<n>`, SH/hearth.ts): what she asked for when she spent time
   * with him at home. Shown to the client, which names the chapter by it.
   */
  home?: { mood: HearthMood };
  /**
   * A main chapter's earlier chapters recalled in detail, by chapter key, in the order they go, chosen once when
   * it was planned so every scene's story context is the same (S/story/canon.ts recallText; hidden from the client).
   * #2615: a date's, a route or repair chapter's, a Character Story's and a friend's story's too, as many as fit the
   * tenth of the memory size recalled by meaning.
   */
  recalled?: string[];
  /** Public-only selections stay outside recalled. A piece index applies only to the same summary. */
  recallPieces?: Array<{ key: string; index?: number; fingerprint?: string; excerpt?: boolean; publicOnly?: boolean }>;
  /**
   * The chapter's story context (S/prompts.ts storyContext's `memory`), saved by its plan or its first scene and
   * sent by every scene of the chapter (hidden from the client). Background memory upkeep can finish mid-chapter, and
   * this is what keeps a scene's context the one the chapter opened with, in the prompt and the cache alike. It keeps
   * what the context is rendered from, not its text, so a scene that must shed part of it sheds part of this one
   * (S/story/canon.ts frozenContext).
   */
  context?: ChapterContext;
  /**
   * The chapter's small memories, by id, in the order they go, chosen by its first scene for everyone in it so
   * every scene sends the same ones; [] when it has none (S/story/beats.ts; hidden from the client).
   */
  memories?: string[];
  /** #2509: the looks its scenes may dress each person in, and what they start in (S/story/scene-looks.ts; hidden). */
  wardrobe?: ChapterWardrobe;
  /**
   * #2710: its cast as its first scene wrote it (S/prompts.ts chapterCastText: every love interest's scene card and what
   * everyone wears as it opens), so every scene sends the same text in its cached part (S/story/beats.ts; hidden).
   */
  cards?: string;
  /** #2710: the fingerprint of the notebooks `cards` was written with; a change writes them again (hidden). */
  cardsNotebooks?: string;
  /**
   * #2458: her friends as its first scene told them (by id, with the rank the prompts gave), so every scene sends the
   * same HER FRIENDS block; [] when none came into it (S/story/beats.ts; hidden from the client).
   */
  friends?: Array<{ id: LiId; level: number }>;
}

/** A segment of a beat: one line of dialogue, one thought, or one piece of narration. */
/**
 * One haptic cue on a line or a message (SH/haptics.ts): an action and a pattern at an intensity (0–1, never
 * capped), for the toy `device` names (as the device list gives it) or for every connected toy that can do it. It loops
 * until a later cue replaces it or the player stops it.
 */
export interface HapticCue {
  action: "vibrate" | "rotate" | "oscillate" | "constrict" | "inflate" | "position" | "stop";
  pattern?: "steady" | "tap" | "pulse" | "wave" | "ramp" | "impact";
  intensity?: number;
  device?: string;
}

export interface Segment {
  /** "" for narration. */
  speaker: string;
  text: string;
  /** An inner line: his (at most one per beat, from stage 2) or the protagonist's thoughts. */
  thought?: boolean;
  /** One of the five faces (SH/faces.ts), on a dialogue or thought line; "" or absent shows his plain portrait. */
  expression?: Face | "";
  place?: string;
  /** The speaker's voice ("male" | "female"), from the beat's `voices`. */
  gender?: string;
  /**
   * #2024: the love interests no longer with the protagonist from this line (they leave, or she leaves them behind); the
   * stage stops showing them until they speak again.
   */
  exits?: LiId[];
  /**
   * What the toys do from this line on (explicit stories with Haptics on): it replaces every cue before it in the
   * beat and loops until the next one.
   */
  haptic?: HapticCue[];
  /**
   * A spoken line as written with the world's Emotion cues on, its bracketed cues kept for the voice model;
   * `text` is the same line without them. Absent when the line had no cue.
   */
  voiced?: string;
  /**
   * #2585: a narration line's sound cue, written with the world's Sound cues on: the words inside its first bracketed
   * cue, in English, as the sound-effects model gets them. `text` is the line without its cues. Never on a spoken line or
   * a thought; absent when the line had none.
   */
  sound?: string;
  /**
   * #2924: how many times the player saved a change to this line (Edit lines); absent on a line as the model wrote it.
   * Its voice is made again for each (lib/audio.ts lineVoiceRequest).
   */
  edited?: number;
}

/**
 * #2924: POST /runs/:run/chapters/:key/beats/:i/lines {rewrites, lines}: lines of a scene the player has seen, with new
 * words and speaker. `at` is the line's place in the mainline (`segments`), or with `choice` and `option` in that
 * option's branch. `speaker` is "" for narration (and, with `thought`, the protagonist's thoughts) or someone in the
 * story: the protagonist, a love interest, a friend or anyone who already speaks in this scene.
 */
export interface LineEdit {
  choice?: string;
  option?: string;
  at: number;
  speaker: string;
  text: string;
  thought: boolean;
}

export interface ChoiceOption {
  /**
   * `option-<n>`, from the option's place in the model's reply; `own` (shared/arcs.ts OWN_OPTION) for the player's own
   * words at a chapter's closing decision, appended once picked (#2146).
   */
  id: string;
  /** The pill's short intent label. */
  text: string;
  /** What the protagonist says or does once picked. */
  selection: { kind: "dialogue" | "action"; text: string };
  /** The branch (empty for a big choice). */
  segments: Segment[];
}

/** The kit's choice shape (player-choices-server.mjs): small choices reconverge; one big choice may end a chapter. */
export interface ForgeChoice {
  /** `choice-<n>`, from the choice's place in the model's reply. */
  id: string;
  kind: "small" | "big";
  /** The zero-based mainline segment after which the options appear. */
  at: number;
  options: ChoiceOption[];
}

/** What one option changes between the protagonist and one love interest (hidden; clamped when applied). */
export interface Effect {
  li: LiId;
  trust?: -1 | 0 | 1;
  tension?: -1 | 0 | 1;
  grievance?: { by: Grievance["by"]; text: string; severity: GrievanceSeverity };
  /** Something the protagonist tells him: he may know it from now on. */
  disclose?: string;
  resolve?: { id: string; status: Exclude<GrievanceStatus, "open"> };
  /**
   * #2046: affection points a side-with pick moves (SH/economy.ts SIDE_WITH_AFFECTION). Set only by the game, never
   * read from a reply; a loss stops at the floor of the level reached.
   */
  affection?: number;
}

/** How far a first-play pick moved a love interest's affection points (POST .../choose). */
export interface AffectionChange {
  li: LiId;
  amount: number;
}

/**
 * The line of a scene a key image opens on: the mainline segment `at`, or with `branch` a line of the option picked
 * after it, `step` lines in (0 is the pick itself).
 */
export interface CgLine {
  at: number;
  branch?: { choice: string; option: string; step: number };
  /** #3154: what was picked at the choices before the line (choiceId → optionId), as a replay can pick otherwise. */
  picks?: Record<string, string>;
}

/** `${R}:beat:${key}:${i}`: one written node. */
export interface Beat {
  key: string;
  i: number;
  kind: NodeKind;
  places: Array<{ name: string; tags: string }>;
  segments: Segment[];
  choices: ForgeChoice[];
  /** First-play canon: choiceId → optionId. Set once; a replay never changes it. */
  choiceCanon: Record<string, string>;
  /** choiceId → optionId → effects (hidden from the client). */
  effects: Record<string, Record<string, Effect[]>>;
  /** Picks whose effects were applied (hidden from the client). */
  applied: Record<string, true>;
  /** A date's beat: choiceId → optionId → how the date's love interest takes it (hidden from the client). */
  scores?: Record<string, Record<string, DateScore>>;
  musicMood: MusicMood;
  /**
   * A key image's brief: `at` is the segment it opens on; `brief` is English. `art` is its paint (S/art/cg.ts).
   * `explicit`: the brief shows sex or nudity on the page; kept only when Heat and the image rating were both Explicit
   * as it was written, and painted explicit only while they still are (S/prompts.ts effectiveImageRating). #3169: on an
   * animated scene either rating allows it, and the picture is painted explicit only while both do (SH/content.ts).
   */
  /**
   * `brief`: the scene writer's own staging, written before 0.50.0 (a key image's prompt is written from the scene since,
   * S/art/cg.ts). `prompt`: that written prompt, kept for the prompt review and the paint after it, and written
   * again on Repaint.
   * `asked` (#3154): the player asked for it on the line they were reading (Paint this scene), `branch` when that line
   * is in a picked option.
   * `film` (#3169): the animated scene made from it, once its picture is on its way; `filmPrompt`: that film's written
   * prompt, and `filmEnd` (#3218) its painted last frame, kept so a retry doesn't pay for them again (both hidden from the
   * client). `offPlan`: a limit or a choice of the
   * player's changed the scene from what its arc planned, so its film is written from the scene alone.
   */
  cg?: CgLine & {
    brief?: string;
    cast: string[];
    explicit?: true;
    asked?: true;
    art?: Paint;
    prompt?: CgWrittenPrompt;
    film?: CgFilm;
    filmPrompt?: FilmWrittenPrompt;
    filmEnd?: CgFilmEnd;
    offPlan?: true;
  };
  /** The furthest mainline segment read (skip-read starts here). */
  readThrough: number;
  /** The player ended the scene at segment `at` (no model call); `veil` is what they chose to veil from then on. */
  easedOff?: { at: number; veil?: LimitId[] };
  written: { at: string; connectionId: string; model: string };
  rewrites: number;
  /** Set once the reader was first served it: a rupture opens no route beat that was never on screen. */
  shown?: true;
  /**
   * A climax node's game: a Confrontation's stance game (P12) or a Closer's (#1938, P12c); `segments` holds its
   * opening. Hidden: the client gets a view.
   */
  confrontation?: Confrontation;
  /** #2046: this beat's side-with choice, and the love interest each of its options backs (optionId → LiId). */
  sideWith?: { choice: string; backs: Record<string, LiId> };
  /** The arc's riddle this beat ends on (its choice RIDDLE_CHOICE), with its one-word answer (hidden from the client). */
  riddle?: { question: string; answer: string };
  /**
   * What this scene's picks and its read to the end changed in the story state, oldest first, so a Rewrite can
   * take them back (S/story/rewrite-undo.ts). Hidden from the client.
   */
  undo?: StateUndo[];
  /**
   * #2509: who changes into another look in this scene (P6's `wear`): WardrobeOwner → look id, one of the chapter's
   * offered looks. They wear it for the whole scene and the ones after it. Hidden from the client.
   */
  wear?: Record<string, string>;
  /**
   * #3154: the lines its writer marked as showing the sex the plan called for, so a picture asked for from there on may
   * be explicit. Hidden from the client.
   */
  sexAt?: CgLine[];
}

/**
 * One change a scene made to the story state: a pick's effects, or its read to the end. `before` and `after`
 * hold the parts of RunState it changed (`lis` and `chapters` by id, other fields whole). `blocked` says why a Rewrite
 * cannot take it back: a read that moved more than the scene (a stage, a repair, his side, the chapter's end).
 */
export interface StateUndo {
  kind: "pick" | "finish";
  /** A pick's choice id. */
  choice?: string;
  /** The picks whose effects a finish applied (they had none applied before it). */
  covers?: string[];
  blocked?: "chapter" | "stage" | "repair" | "his-side" | "clearing";
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

// A chapter's climax game, one call: the Confrontation (P12: three rounds of Press, Hold, Yield or Reveal) or
// the Closer (#1938, P12c: three rounds of Reassure, Tease, Mirror or Ask). Both share these shapes; a game's moves
// and endings are its kind's (SH/arcs.ts CLIMAX_MOVES, CLIMAX_ENDINGS).

export interface ConfrontationOption {
  /** The pill's short label. */
  label: string;
  /** What the protagonist says or does. */
  selection: { kind: "dialogue" | "action"; text: string };
  /** The love interest's answer to the move (1–3 segments). */
  segments: Segment[];
  /** How the move shifts their composure, or a Closer's guard (hidden; S/story/confrontation.ts). */
  composure: -1 | 0 | 1;
}

export interface ConfrontationRound {
  /** The love interest's lines opening the round; they follow from any move of the round before. */
  his: Segment[];
  /** One option per move of the game's kind. */
  options: Partial<Record<ClimaxMove, ConfrontationOption>>;
}

/** Stored on the beat. `picks` are the first-play moves, in round order; `ending` is set with the last pick. */
export interface Confrontation {
  /** "closer" for a Closer; absent for a Confrontation (every game stored before 0.4.0 is one). */
  kind?: "closer";
  /** The love interest the game is played with. */
  li: LiId;
  rounds: ConfrontationRound[];
  /** One list per ending of the game's kind. */
  endings: Partial<Record<ClimaxEnding, Segment[]>>;
  /** What a walkout (major) or a Shut out (minor) leaves between them. */
  grievance: { text: string; severity: "major" | "minor" };
  /** What the protagonist tells them with Reveal or Mirror, as one third-person sentence. */
  disclosure: string;
  picks: ClimaxMove[];
  ending?: ClimaxEnding;
}

export interface ConfrontationOptionView {
  label: string;
  selection: ConfrontationOption["selection"];
  /** His answer: only on the stance that was picked. */
  segments?: Segment[];
}

export interface ConfrontationRoundView {
  /** 1–3. */
  round: number;
  his: Segment[];
  /** One option per move of the game's kind, in its order. */
  options: Partial<Record<ClimaxMove, ConfrontationOptionView>>;
  /** The first-play move, once picked (a replay keeps it). */
  picked?: ClimaxMove;
}

export interface ConfrontationEndingView {
  kind: ClimaxEnding;
  segments: Segment[];
}

/**
 * A climax game as the client sees it, with the beat's own fields (its `kind`, the node's, says which game it is): the
 * opening, every round played and the one being played, and the ending once reached. Composure (a Closer's guard) is
 * never shown, nor the answers to moves not taken, nor an ending not reached. Its reading position (`readThrough`, POST .../read {segment}, an Ease off's `at`) indexes its
 * mainline: the opening, then each shown round's `his` lines (a stance's answer shares its round's last index), then
 * the ending.
 */
export type ConfrontationView = Omit<BeatView, "segments" | "choices" | "choiceCanon"> & {
  li: LiId;
  opening: Segment[];
  rounds: ConfrontationRoundView[];
  ending?: ConfrontationEndingView;
};

/** POST .../beats/:i/stance {round, stance}: a Confrontation's stance or a Closer's move. */
export interface StanceResult {
  /** The round just played, with its pick and his answer. */
  round: ConfrontationRoundView;
  /** The next round, until the last one is played. */
  next?: ConfrontationRoundView;
  /** After the last round. */
  ending?: ConfrontationEndingView;
  confrontation: ConfrontationView;
  /** As for a choice: something changed between them ("He'll remember that."). */
  remembered: boolean;
  rememberedBy: LiId[];
}

// Story wire shapes

export type ChapterState = "unplanned" | "in-progress" | "done";
export type BeatState = "unwritten" | "ready" | "read";

/** A chapter as the client sees it: no guides and no ledger (the plan is the hidden story). */
export type ChapterView = Omit<
  Chapter,
  | "nodes"
  | "ledger"
  | "connectionId"
  | "date"
  | "music"
  | "prestige"
  | "thoughts"
  | "gift"
  | "hisSide"
  | "recalled"
  | "recallPieces"
  | "memories"
  | "cards"
  | "cardsNotebooks"
  | "friends"
  | "context"
  | "friendStory"
> & {
  music?: Pick<ChapterMusic, "track">;
  nodes: Array<Pick<ChapterNode, "i" | "kind" | "moment" | "cg" | "gate">>;
  /** #2458: a friend's story without its plan's look or memento brief; a memento shows its paint once asked for. */
  friendStory?: Omit<NonNullable<Chapter["friendStory"]>, "look" | "memento" | "pendingInvite"> & {
    memento?: { art: Paint };
  };
};

/**
 * A beat as the client sees it: without its effects, its stored confrontation (POST .../beats/:i sends a view) or a
 * date's scores.
 */
export type BeatView = Omit<Beat, "effects" | "applied" | "confrontation" | "scores" | "undo" | "riddle" | "sexAt"> & {
  /** The riddle's question alone. */
  riddle?: { question: string };
  /** False when a Rewrite cannot take this scene's picks or read back (S/story/rewrite-undo.ts rewriteBlock). */
  rewritable?: boolean;
};

/** GET /runs/:run/art/scene: what the reader polls while a beat's art is painting. */
export interface SceneArt {
  /** The beat's places in order, each with its record (a place never recorded has no art). */
  places: PlaceArt[];
  /** The beat's key image with its paint, or null. */
  cg: NonNullable<BeatView["cg"]> | null;
  /** Cleaned faces for the look he stands in here; originals awaiting or failing cleanup are never stage art. */
  faces: Record<LiId, Partial<Record<Face, string>>>;
  /** Faces are still painting or being freely cleaned; failed/stopped work never keeps polling. */
  facesComing: LiId[];
  /**
   * A his-look5's first-wear scene (`story-<item>`): its love interest stands in that look, not the one he wears now, as
   * RunLiView's stage fields (its cut-out once ready, its cleaned faces once a set is). #2509: in any other scene, the
   * look the scene dresses him in, when that is not his Home look. Absent when everyone stands in their Home look.
   */
  looks?: Record<LiId, Required<Pick<RunLiView, "worn" | "expressions" | "cut">>>;
  /**
   * A first-wear scene's look is still painting, or its free cut-out is on the way: the reader polls until he stands in
   * it. Absent otherwise, also for a look waiting for Paint, failed or stopped.
   */
  lookComing?: true;
  /**
   * The recurring side characters who speak in this beat, by the speaker name as the beat writes it, while Side
   * character sprites is on (S/art/side-sprites.ts). Absent with none.
   */
  sides?: Record<string, SideSpriteView>;
}

/** A recurring side character's sprite as the reader sees it: one neutral full-body picture, never a face. */
export interface SideSpriteView {
  /** Their record's key (POST /runs/:run/art/side {key}). */
  key: string;
  /** The sprite's paint record, or null before it is asked for (their look is still being written). */
  art: Paint | null;
  /** The sprite: its cut-out once ready, or the painted image when cleanup failed. */
  url?: string;
  /** `url` is a cut-out (no backdrop). */
  cut?: true;
  /** It is being painted or cut out: the reader polls. */
  coming?: true;
  /**
   * #2458: a friend's own sprite (`key` is `friend:<id>`): repainted from Your cast, never from the reader, and shown
   * in the line's face from `faces` (cut-outs only) once those are painted.
   */
  friend?: true;
  faces?: Partial<Record<Face, string>>;
}

export interface StoryChapterEntry {
  key: string;
  kind: ChapterKind;
  title: string;
  li?: LiId;
  /** A route chapter: the stage it opens. */
  stage?: number;
  lead: LiId;
  state: ChapterState;
  beatsRead: number;
  /** How many nodes the chapter has. */
  nodes: number;
  /** The story arc a main chapter belongs to, for grouping the list; absent before arcs existed. */
  arc?: number;
  /** #2458: a friend's own story (kind "story"): its kind, the friends in it and a rank story's level. */
  friendStory?: { kind: FriendStoryKind; friends: LiId[]; level?: number };
  /** #2459: the story's finale or epilogue. */
  ending?: "finale" | "epilogue";
}

/**
 * A story open to play (StoryView `open`): a chapter that exists and is not read to its end. A date (kind
 * "date") is played on the date screen; every other one is read in the reader by its key.
 */
export interface OpenStoryEntry extends StoryChapterEntry {
  /** The kind of the Wish item whose own story this is (a Memory's, a Moment's, a look's first wear). */
  item?: ItemKind;
}

export type LeadReason = "least-recent" | "ripe-conflict";

/** A rupture's repair chapter on offer ("Make it right"): planned on POST /runs/:run/repairs/:li, or already planned. */
export interface RepairEntry {
  li: LiId;
  key: string;
  /**
   * #2156: his own grievance with her: he can't lead a chapter and his repair waits until `had` main chapters reach
   * `needed`. Absent for a rupture she holds (from before #2156).
   */
  space?: { had: number; needed: number };
}

/** One story arc (#1980): the long-term plan a run of main chapters follows. Its hidden text never leaves the server. */
export interface StoryArc {
  version: number;
  number: number;
  kind: "story" | "breathing";
  /** What the Story screen shows: a spoiler-free name and promise. */
  label: string;
  theme: string;
  /** How the arc ends up: the protagonist's stake in it. */
  goal: string;
  /**
   * The arc planner's general direction for whoever writes this arc's chapters and scenes (how it is written,
   * never what happens; mostly what the player's survey asked for). Every chapter call of the arc carries it
   * (S/prompts.ts storyContext); the player never sees it. Absent from an arc planned before, or with nothing to say.
   */
  directions?: string;
  /** The first and last main chapters it covers (absolute, never renumbered). */
  from: number;
  endsAt: number;
  /** One short purpose per chapter, with any love interests the arc requires on the page. */
  plan: Array<{ n: number; purpose: string; appearances?: LiId[] }>;
  /** How it ends, the big event its last chapter carries. */
  endsWith: { n: number; what: string } | null;
  /** What of the mystery is revealed, and in which chapter. */
  reveals: Array<{ n: number; kind: "piece" | "truth"; li?: LiId; what: string }>;
  antagonist: { name: string; want: string; whyNow: string } | null;
  /** The love interest this arc brings into the cast (#1983), and the one scene they are met in. */
  newcomer: { li: LiId; how: string } | null;
  /** How this arc was asked for: the story goes on, a breathing room, or someone new arrives. */
  choice: { kind: ArcChoice };
  /**
   * A story arc's optional judgment (#2047), and the main chapters whose end may close on it. Which answer is true is
   * never stored with it: the world's truth, or the arc's ending or reveal that answers it, names it (S/story/arc.ts).
   */
  judgment?: ArcJudgment & { chapters: number[] };
  /**
   * #3169: the arc's animated scenes, one or two, each in another main chapter `n`: `what` happens in it. Absent from an
   * arc planned while videos were off, or by a planner that named none (S/schemas/story-arc.ts animatedScene).
   */
  animated?: Array<{ n: number; what: string }>;
  plannedAt: string;
  connectionId: string;
}

/** How the player asks for the next arc, once one ends (#1983). */
export type ArcChoice = "continue" | "breathe" | "newcomer";

/** The arc as a player sees it: its name, its range and how far in they are. Never its plan or hidden text. */
export interface StoryArcView {
  number: number;
  kind: "story" | "breathing";
  label: string;
  from: number;
  endsAt: number;
  /** How many of its chapters are read. */
  read: number;
  done: boolean;
}

/** GET /runs/:run/story */
export interface StoryView {
  chapters: StoryChapterEntry[];
  /**
   * Every story open to play, a main chapter first, then the oldest first: the dates and friends' hangouts
   * `chapters` leaves out too. Absent from an older server.
   */
  open?: OpenStoryEntry[];
  /** The next main chapter and its two Lead candidates; null while a chapter is unfinished or a big choice waits. */
  next: { kind: "main"; number: number; candidates: Array<{ li: LiId; reason: LeadReason }> } | null;
  /** Each love interest's stage and next route chapter, in cast order. */
  routes: RouteEntry[];
  /** A repair chapter for each love interest a rupture stands with. */
  repairs: RepairEntry[];
  /** The story arc being played, or null before arcs existed in this run (a legacy run plans its first on demand). */
  arc: StoryArcView | null;
  /** The ways on once an arc has ended, and no next arc is planned yet; null while one is being played. */
  arcChoice: { options: ArcChoice[]; castFull: boolean } | null;
  /**
   * #2025: each love interest with an extra story unlocked and not written yet, and the chapter key it will have (POST
   * /runs/:run/prestige/:li writes it). Optional while an older view is cached.
   */
  prestige?: PrestigeEntry[];
  /**
   * Each love interest's bond rank waiting to be opened (`story-bond-<li>-<level>`, POST /runs/:run/bond/:li).
   * Optional while an older view is cached.
   */
  bond?: BondEntry[];
  /** #2155: each love interest's side waiting in Routes, or being read. Optional while an older view is cached. */
  hisSides?: HisSideEntry[];
  /**
   * #2458: why no friend may join now (`full`: as many friends as love interests; `arc`: one joined in this arc), or
   * null when one may. Absent from an older server.
   */
  friendBlock?: "full" | "arc" | "ending" | null;
  /**
   * #2458: each friend's story offers, in the order they joined: the rank story waiting (its level and key), a make-up
   * story while their grievance stands (open once it has had its space), a clear-the-air scene she accepted, whether
   * she told them she is upset, and the love interests their Wingman can talk to now.
   */
  friendStories?: FriendStoryEntry[];
  /** #2459: End the Story: on offer, the finale's and the epilogue's keys once planned, and when it ended. */
  ending?: {
    offered: boolean;
    finale?: string;
    epilogue?: string;
    ended?: string;
  };
  /**
   * #2982: the next arc's or main chapter's plan, which goes on when its request is lost: the one running, else the
   * last that failed until the next starts. Kept in the server's memory; absent from an older server.
   */
  plan?: StoryPlanView | null;
  /**
   * #3107: the route, repair, extra, bond or friend story, or the ending's next step, planned in the background; null
   * for none. Absent from an older server, which plans it while the request waits.
   */
  sideStory?: SideStoryPlan | null;
}

/**
 * #2982: an arc's or main chapter's plan (POST /arcs, POST /chapters/next): the way on (`target` of an arc) or the Lead
 * (of a chapter, SOLO_PLAN_TARGET for "No one"), the arc's or chapter's number and, on failure, the route's answer.
 */
export type StoryPlanView = { kind: "arc" | "chapter"; target: string; number: number } & (
  { state: "planning" } | { state: "failed"; status: number; body: OtomeErrorBody }
);

/** #2458: what the Story screen offers with one friend (StoryView.friendStories). */
export interface FriendStoryEntry {
  id: LiId;
  rank: { level: number; key: string } | null;
  /** Their grievance with her: its text, the space it has had of what it needs, and its make-up story once open. */
  held: { text: string; space: number; need: number; key?: string } | null;
  upset: boolean;
  /** Her accepted invitation's scene to clear the air, while unread. */
  air?: string;
  /** Their rank-5 finale is read. */
  finale: boolean;
  /** The love interests whose grievance their Wingman can smooth over now (empty once used this arc). */
  wingman: LiId[];
}

/** A bond rank whose story is waiting to be opened. */
export interface BondEntry {
  li: LiId;
  key: string;
  rank: number;
  name: string;
}

/** An unlocked extra story waiting to be written (#2025). */
export interface PrestigeEntry {
  li: LiId;
  key: string;
}

/** GET /runs/:run/chapters/:key */
export interface ChapterDetail {
  chapter: ChapterView;
  beats: Array<{ i: number; state: BeatState }>;
}

/** What one request earned. */
export interface Grant {
  /**
   * #2153: `gift` is a birthday scene's gift, paid when it is read to its end, never capped. #2458: `friend` is a
   * friend's affection for speaking in a main chapter (`li` names the friend). `foil` is the share of a love interest
   * beside the Lead in a main chapter, one grant for each of them.
   */
  source: "beat" | "chapter" | "lead" | "foil" | "gift" | "friend";
  starlight?: number;
  li?: LiId;
  affection?: number;
}

/**
 * What an activity (Read Him, a date, a Claw round, a Kitty Cards game, #2542 a Cook together round) earned, within the
 * day's caps (a date's affection has none, #2608). #2128: `gift` is the affection a gift given on a date earns beside
 * the date's own, never capped (the gift was paid for in Starlight).
 */
export interface ActivityGrant {
  source: "read-him" | "read-me" | "tarot" | "date" | "claw" | "kitty" | "pinball" | "cook" | "gift";
  starlight?: number;
  li?: LiId;
  affection?: number;
}

/** POST .../beats/:i/read */
export interface ReadResult {
  grants: Grant[];
  starlight: number;
  /** True once the chapter's last node has been read (by this read or an earlier one). */
  chapterDone: boolean;
  /** This read passed a route chapter's gate and moved him to `stage`. */
  stageUp?: { li: LiId; stage: number };
  /** This read finished a repair chapter, and the rupture with him is closed. */
  repaired?: LiId;
  /**
   * #2155: this read was a big moment his side of this arc will retell, or it finished a chapter where one came, whose
   * side now waits in Routes.
   */
  hisSide?: LiId;
  /** False once this read moved more than the scene, so a Rewrite cannot take it back. */
  rewritable?: boolean;
}

/**
 * GET /runs/:run/who-said-what (#2041): lines the love interests said in the story read so far, shuffled, each with who
 * said it, and the love interests to choose from in cast order; both empty when there is too little to play.
 */
export interface WhoSaidWhatView {
  choices: LiId[];
  lines: Array<{ li: LiId; text: string }>;
}

/** GET and POST /runs/:run/memory/relationships return these private memories for the story's love interests. */
export interface RelationshipMemory {
  id: string;
  li: LiId;
  text: string;
  pinned: boolean;
  kind?: "preference" | "promise";
  /** The chapter key, if this memory came from a chapter. */
  source?: string;
  sourceTitle?: string;
  sourceNumber?: number;
}

export type RelationshipMemoryEdit =
  { li: LiId; id?: string; text: string; pinned: boolean } | { li: LiId; id: string; remove: true };

/**
 * GET /runs/:run/memory/status and POST .../memory/retry → {status}: the kit's story memory status. `error` is a failed
 * summary, which waits for Retry (S/memory/memory.ts).
 */
export interface MemoryStatus {
  phase: "ready" | "pending" | "stale" | "error";
  retryable: boolean;
  /**
   * English, for Debug: not-prepared, interrupted, source-changed, generation-failed, … With `error`,
   * `context-too-small` (the memory model too small) and `timeline-too-long` (its condensed timeline came back
   * over its length twice) say the server wrote `message` itself, not the provider.
   */
  reason?: string;
  recordCount?: number;
  /**
   * The failed summary call's own message, as the provider gave it (English, raw), or the server's own when the memory
   * model's context holds not even the smallest summary or condensing request (reason `context-too-small`); only with
   * `error`.
   */
  message?: string;
  /** No connection can write summaries (the world names none for the memory job): memory waits for one. */
  noConnection?: boolean;
  /** How many finished chapters (dates and Character Stories too) have no summary yet. */
  unsummarized?: number;
}

/**
 * GET /runs/:run/memory/recall and POST .../memory/recall/retry → {status}: the long-term recall index
 * (S/memory/recall-index.ts). `failed` waits for Retry indexing, with the error (English, raw).
 */
export interface RecallIndexStatus {
  phase: "indexing" | "ready" | "failed";
  /** How many chapter summaries and small memories (`total`, #2430) are indexed for the story's embedding model. */
  indexed: number;
  total: number;
  message?: string;
  /** This Engine lets the story use a connection's embedding model (capability API 1.818); otherwise only Built-in. */
  choosable: boolean;
}

/**
 * #2675: GET /runs/:run/memory/summaries, and POST the same path {key, text} → {summaries}: every saved summary the
 * story's prompts may send, the condensed story so far first (`key` SH/memory.ts SUMMARY_HEAD_KEY), then each chapter's
 * in story order with the chapter as the Story screen names it (none for a chapter no longer saved).
 */
export interface SavedSummaryView {
  /** The memory's source key for it (JSON [kind, chapter key]), or SUMMARY_HEAD_KEY. */
  key: string;
  chapter?: Pick<StoryChapterEntry, "key" | "kind" | "title" | "li" | "friendStory" | "ending"> & { number?: number };
  text: string;
  /** Its chapter is condensed into the story so far, whose text an edit of this one leaves as it is. */
  condensed?: true;
}

// Wire shapes

/** The world as the client sees it: no mystery truth or pieces, no web secrets, no music briefs, no message quotas. */
export type WorldView = Omit<
  World,
  "mystery" | "web" | "audio" | "phoneDaily" | "groupDaily" | "inviteWeekly" | "friendWeekly" | "friendInviteWeekly"
> & {
  mystery: { question: string };
  web: Omit<WebRow, "secret">[];
  audio: Omit<WorldAudio, "briefs">;
};

export interface RunLiView {
  id: LiId;
  name: string;
  pronouns: Pronouns;
  /** `card` when they joined the story from a character card. */
  source: Unit["source"];
  /** His Engine card (his explicit Engine voice), when he comes from one. */
  cardId?: string;
  /** The voice pool for a love interest without an Engine voice. */
  voiceGender: Unit["voiceGender"];
  accent: string;
  /** Which portrait picker chose `accent`; absent means an older one, so the client picks again. */
  accentSampler?: number;
  portrait?: string;
  /** Visual intent only, safe to read without opening a spoiler-heavy Bible. */
  look?: Pick<Bible["look"], "identityLine" | "outfitLine">;
  /** His look's paint record (the forge screen shows a failed paint's reason in debug mode). */
  art?: Paint;
  /** Which of this view's images are cut-outs (no backdrop): shown whole rather than cropped and faded. */
  cut?: string[];
  /** His bible lists his tastes (#1936): only that it does, never its text. */
  intimacy?: true;
  /** 1–20: route chapters gate levels through 10, then bond stories gate the higher ranks. */
  level: number;
  /** Current-level progress only; optional while a pre-update run view remains cached. */
  affectionProgress?: { current: number; required: number };
  /**
   * The bond rank he stands at, from 11 on (Named … Always); `played` bond stories of the ten, and the level the
   * next one opens, null at the last rank. Absent below 11.
   */
  bond?: { level: number; name: string; played: number; next: number | null };
  /** At the last bond rank (20), his finale read (#2025): prestige points and the extra stories unlocked. */
  prestige?: Prestige;
  stage: number;
  /** His painted faces for the current look, once the whole set is ready and expressions are on. */
  expressions?: Partial<Record<Face, string>>;
  /**
   * Repaint expressions for the current look: `pending` while its new faces paint in the background, `stopped`
   * or `failed` (with the reason) when they did not land; absent when none was asked or they landed.
   */
  facesPaint?: Paint;
  /** The look he wears from His Wardrobe, when not his base portrait (its outfit id and image). */
  worn?: { id: string; url: string };
}

/** One plan per run and activity. The player's text stays out of the status. */
export type BackgroundPlan = { id: string; cast: LiId[] } & (
  { state: "planning" } | { state: "failed"; code?: OtomeErrorCode }
);

/**
 * #3107: a background plan started from a window that may still be open when it ends: a failure keeps the route's answer
 * for it, and a saved plan the chapter's key, so the window can open it. Kept until the run's next plan of its sort.
 * `ask` is the window's own id for the request that began it.
 */
export type WindowPlan = { id: string; cast: LiId[]; ask?: string } & (
  | { state: "planning" }
  | { state: "failed"; code?: OtomeErrorCode; status: number; body: OtomeErrorBody }
  | { state: "ready"; key: string }
);

/** #3107: a story the Story screen plans in the background; `cast` holds whose it is (nobody for the ending). */
export type SideStoryKind = "route" | "repair" | "prestige" | "bond" | "rank" | "mend" | "ending";
export type SideStoryPlan = WindowPlan & { kind: SideStoryKind };

/** GET /runs/:run, and the `view` of POST /runs. */
export interface RunView {
  runKey: string;
  world: WorldView;
  /** #2570: with their bible once it is written; its `intimacy` only while Heat is NSFW. */
  player: PlayerView;
  lis: RunLiView[];
  forge: ForgeStatus;
  /** Free sprite cleanup is still running; poll the run until the retained look's derivative is ready. */
  cutoutsPending?: true;
  /** GET /runs/:run (#2044): every sticker the player has, the protagonist's five first. */
  stickers?: StickerView[];
  /** A sticker set is being designed or a sticker painted in the background: poll the run until it lands. */
  stickersPending?: true;
  starlight: number;
  /** The items won from Wish not looked at yet, by where they are kept (absent from an older server). */
  unseen?: UnseenCounts;
  /** GET /runs/:run: the prologue has been read to its end (Begin then goes straight Home). */
  prologue?: boolean;
  /** A player invitation is being planned. Follow it even if the run opens straight onto Home. */
  datePlanning?: true;
  /** A Hangout is being planned. Only poll the Album while there is work to follow. */
  hangoutPlanning?: true;
  /** #2458: her friends, in the order they joined; absent from an older server. */
  friends?: RunFriendView[];
  /** #2459: when the story ended (its epilogue read): it only opens to look at. */
  ended?: string;
  /**
   * What the menu keeps locked for now in a story begun on 0.51.0 or later, each present only while locked:
   * Wish until a main chapter is read to its end, Games until the first arc is. Absent from an older server.
   */
  locked?: { wish?: true; games?: true };
}

/** #2475: who a love interest and a friend both are in the run view, with their looks: what Your cast edits alike. */
export type RunCastMember = Pick<
  RunLiView,
  | "id"
  | "name"
  | "pronouns"
  | "source"
  | "cardId"
  | "voiceGender"
  | "accent"
  | "accentSampler"
  | "portrait"
  | "look"
  | "art"
  | "cut"
  | "expressions"
  | "facesPaint"
  | "worn"
>;

/** #2458: a friend as the client sees them: their looks, as a love interest's, and their level, 1–5 (stars). */
export type RunFriendView = RunCastMember &
  Pick<RunLiView, "level"> & {
    affectionProgress: { current: number; required: number };
    arc: number;
    /** #3150: a child friend (SH/friends.ts isChildAge). */
    child?: true;
  };

export type SetupLi =
  | { source: "card"; cardId: string; pronouns: Pronouns }
  | { source: "archetype"; archetype: string; name: string; pronouns: Pronouns; notes?: string }
  /** #2925: the love interest at `index` of SetupInput's `bibles`, with his bible and portrait, under his own name. */
  | { source: "bible"; index: number; pronouns: Pronouns };

/**
 * #2570: the protagonist a new story starts with, from an Engine persona (an absent `source` is a persona, as an older
 * client sends it) or made new with the quiz and the sheet (SH/mc-quiz.ts). `kinks` is the free-text "Kinks and
 * turn-ons", asked under NSFW Heat only: the server drops it under SFW. Limits: name ≤ MC_NAME_MAX, age a whole number
 * of 18 or more (absent: the model picks an adult age), each sheet field ≤ MC_SHEET_MAX (backstory MC_BACKSTORY_MAX),
 * kinks ≤ MC_KINKS_MAX; `avatar` is a PNG, JPEG or WebP data URL of at most PLAYER_AVATAR_MAX_BYTES decoded.
 */
export type SetupProtagonist = { pronouns: Pronouns; traits: string[]; goal: string; kinks?: string } & (
  | { source?: "persona"; personaId: string }
  | { source: "quiz"; name: string; age?: number; quiz: McQuizAnswers; sheet: McSheet; avatar?: string }
  /** #2925: the protagonist of SetupInput's `bibles`, with their bible, name and portrait; no bible is written. */
  | { source: "bible" }
);

/**
 * #2570: POST /runs/:run/player/bible, for a story whose protagonist has no bible yet: written from their persona, or
 * from the quiz and the sheet. The story keeps the protagonist's pronouns either way, and their name unless the quiz
 * gives a new one (≤ MC_NAME_MAX), which is saved with the bible.
 */
export type PlayerBibleRequest =
  | { source: "persona" }
  | { source: "quiz"; name?: string; age?: number; quiz: McQuizAnswers; sheet: McSheet; kinks?: string };

/** POST /runs {setup}. Limits: premise ≤2000, traits ≤5, goal ≤300, notes ≤500, banned phrases ≤2000, 2–5 LIs. */
export interface SetupInput {
  title?: string;
  premise: string;
  /** False to plan a character-driven romance without an overarching central mystery; absent or true keeps it on. */
  centralMystery?: boolean;
  language: string;
  writingStyle?: string;
  bannedPhrases?: string;
  /** #2637: the Engine lorebooks the story uses (S/schemas/world.ts LOREBOOKS_MAX at most). */
  lorebookIds?: string[];
  protagonist: SetupProtagonist;
  lis: SetupLi[];
  content: ContentSettings;
  images: Pick<ImageSettings, "connectionId" | "rating" | "ask" | "expressions" | "styleProfileId" | "style">;
  connections: Connections;
  /** #2424: Settings → Connections' numbers, asked at setup; absent or 0: off, as before. */
  dailyMessages?: number;
  groupSquabbles?: number;
  dateInvites?: number;
  /** #2448: Settings → Audio's voices and music, asked at setup so the prologue starts with them; absent: all off. */
  audio?: SetupAudio;
  /** #2925: the Bibles file the `bible` love interests and protagonist come from (SH/bible-file.ts), read again whole. */
  bibles?: BibleFile;
}

/** The voices and music the setup asks for (Settings → Audio keeps the rest at its defaults until changed there). */
export type SetupAudio = Pick<
  AudioSettings,
  | "tts"
  | "otherVoices"
  | "emotionCues"
  | "soundCues"
  | "generate"
  | "chapterThemes"
  | "musicFolder"
  | "audioConnectionId"
>;

/** POST /runs/:run/settings. Raising a gated setting needs the 18+ gate; lowering one never does. */
export interface SettingsInput {
  content?: ContentSettings;
  images?: Partial<
    Pick<
      ImageSettings,
      | "connectionId"
      | "rating"
      | "ask"
      | "expressions"
      | "styleProfileId"
      | "style"
      | "sideSprites"
      | "nameKnownCharacters"
      | "library"
    >
  >;
  /** #3169: `connectionId` null and an empty `explicitConnectionId` choose none; `maxSeconds` is a whole number. */
  videos?: Partial<VideoSettings>;
  connections?: Connections;
  language?: string;
  writingStyle?: string;
  bannedPhrases?: string;
  /** #2637: the Engine lorebooks the story uses (S/schemas/world.ts LOREBOOKS_MAX at most); [] uses none. */
  lorebookIds?: string[];
  /** 0 to DAILY_MESSAGES_MAX (SH/home.ts). */
  dailyMessages?: number;
  /** #2154: the group chat's squabbles a day, 0 to DAILY_MESSAGES_MAX. */
  groupSquabbles?: number;
  /** #2424: date invitations a week, 0 to DATE_INVITES_MAX. */
  dateInvites?: number;
  /** #2458: her friends' messages and hangout invitations a week, each 0 to DATE_INVITES_MAX. */
  friendMessages?: number;
  friendInvites?: number;
  /** #2571: the memory size, one of SH/memory.ts's sizes (isMemoryTokens); any other value is a 400. */
  memoryTokens?: number;
  /** #2728: hand sex scenes to `connections.sex` (World.sexScenes). */
  sexScenes?: boolean;
}
