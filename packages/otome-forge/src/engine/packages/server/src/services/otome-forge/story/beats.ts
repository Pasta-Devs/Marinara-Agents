// Otome Hearth: beats. The narrator's reply checked and saved, the one-beat lookahead, Rewrite, the first-play pick,
// reading to the end, and Ease off
// - A beat is written once (readOrGenerate inside the run's foreground queue): a request that lands behind the
//   lookahead returns the stored beat. After any beat is served, the next node is queued too, unless this beat ends on
//   a big choice. Every write runs inside the run's cancellation scope, so Cancel stops it before anything is saved.
//   #3093: one write per scene at a time. Whoever else asks for it meanwhile gets that write's scene or its failure,
//   and an ask sent again after its write failed gets the failure (writeOnce, keepFailure): only the player's next tap
//   writes a failed scene again.
// - The reply goes through the kit's forgeNormalizeChoiceBeat around Otome's own normalizeBeatBody (segments, five
//   faces, thoughts, places, music, a CG brief); each option's `effects` are read from the raw reply by the indexes the
//   kit numbers choices and options with (`choice-<c+1>`, `option-<o+1>`), because its normalizer drops unknown fields.
// - #2503: while a main chapter's plan has a question about the protagonist the player has not answered, no beat of it
//   is written (409 `needs-answer`, and the lookahead waits) nor eased off unwritten; a Rewrite or an Ease off of a
//   beat already written is not held.
// - Rewrite: the current scene or the one just finished, until the next one opens. Only a saved replacement drops the
//   lookahead. A pick, a read or an Ease off during generation keeps the old scene (409).
// - The first canonical pick is saved on the beat once; its effects reach the state in one revision-checked write of
//   `${R}:state` (S/state/relationship.ts applyChoiceEffects), whose `applied` entry makes it exactly once. A replay
//   changes nothing, and a big choice never changes. A pick whose effects never landed (its request stopped between
//   the two writes) is applied when the beat is counted as read, in that same write.
// - Your own words (#2146): a chapter's closing decision (its one big choice, on its last node's last segment, after
//   which nothing is written) may be answered in the player's own words instead of an offered option. The same write
//   that makes it canon appends them to that choice as one more option (OWN_OPTION, labelled OWN_ANSWER_LABEL, the
//   words as its selection, no branch), so its canon, the next chapter's prompts and story memory carry them as any
//   pick. It has no effects (no trust, tension, grievance, disclosure, resolve or affection); the rest of the read
//   (Starlight, ledgers, a gate, a repair, memory upkeep) is as for any pick. Every other choice takes only its
//   options.
// - Reading a beat to its end for the first time grants its Starlight; reading the chapter's last node completes it
//   (Starlight, the love interests' affection, ledgers, lastLead), then starts memory upkeep in the background. The Lead
//   earns by how the chapter's climax ended (climaxEnding, read as its last node finishes).
// - Ease off: no model call. The beat's canon is cut at the segment on screen and closed with EASE_OFF_MARKER, the
//   beat counts as read, and the lookahead written from the uncut scene is removed (again on a retry, and by the
//   lookahead itself when it was saved just after the cut). A Confrontation eased off after its ending keeps its canon
//   whole, so its lookahead stays.
// - #2924, Edit lines: no model call. Lines of a scene on screen (never a Confrontation's or a Closer's) get the
//   player's words and speaker (editLines), in the stored beat, so the next scenes and memory read them; summaries
//   already written keep the old lines (the kit's first canon). A speaker is "" or someone in the story. The lookahead
//   written from the old lines is removed, as Ease off removes it (and by the lookahead itself, as for a cut, when the
//   scene it follows was edited while it was written).
//   ponytail: a lookahead being written while an earlier scene than the one it follows is edited is kept; the upgrade
//   path is generateBeat's basis counting the edits of every scene before it.
// - A chapter's small memories (cached, and never switching between scenes): its first
//   scene recalls the pool for everyone in its nodes and saves the ones it sent on the chapter (`memories`, a
//   revision-checked write that keeps what an earlier call saved); every later scene, Confrontation and Closer of the
//   chapter sends exactly those (S/story/canon.ts `pool`). A memory made meanwhile waits for the next chapter.
// - Long-term recall (S/story/canon.ts): every scene of a chapter sends exactly the earlier chapters its plan chose
//   (`recalled`). #2615: a Character Story with no plan call (a Moment, a first-wear scene) chooses them in its first
//   scene, as a plan would, and saves them the same way, so a scene that writes it again sends the same ones. #2676:
//   with no plan to wait for, its nodes' places, where they name one, go to that choice
//   (S/story/canon.ts `places`), as a date's own place goes to its plan's.
// - A date's beat (chapter kind "date") has exactly one small choice whose options each carry a hidden `score`
//   (−1/0/1, how the date's love interest takes it; at least one scores 1), read by index like the effects and saved
//   as `beat.scores`. A date never ends on a big choice, and an option opens a grievance only on a date planned to go
//   wrong, and then at most a minor one. S/minigames/date-night.ts totals the scores of the first-play picks.
// - A side-with node (#2046, a main chapter's node its plan marked: S/story/chapters.ts) has exactly one small choice
//   with one option per love interest present, each naming in a raw `backs` whom it sides with, read by index and saved
//   as `beat.sideWith`. Its effects are the game's (sideWithEffects), never the reply's: the one backed gains affection
//   and trust, each one passed over loses some affection (never below the level reached) and the tension rises. It is
//   a first-play pick like any other, so a replay changes nothing.
// - A confrontation node with a love interest in it is written by P12 as a stance game (S/story/confrontation.ts):
//   the beat's segments are its opening. Each stance is saved on the beat once (chooseStance) and its effects reach
//   the state in one revision-checked write, exactly once; the next node is written only after the ending, since the
//   canon waits for it. The beat is read to its end once the ending is reached (or it was eased off).
// - Route chapters: the gate's read moves his stage, in the same state write that counts it (S/state/stages.ts
//   passGate); a repair chapter's resolving node closes the rupture the same way (healRupture). While a rupture
//   stands, none of his route chapters opens a beat (409 `locked`) and his gate is not counted read (stages.ts
//   gateShut); a beat already on screen can still be finished, and what was read still replays. A stage-5 gate must
//   end on one big choice.
// - #2156: a pick lands in a story arc (the main chapter's own, else the newest; 0 before arcs), looked up only when it
//   may open his grievance with her, which opens once an arc (S/state/relationship.ts). Only his repair clears that
//   grievance: any other node's `resolves`, planned before #2156 too, never closes it. His repair read to its end pays
//   its clearing (S/state/rewards.ts payClearing) in the read's write, once the grievance is closed.
// - #2155, his side (S/story/his-side.ts): a read that counts a big moment notes it for his side of the arc, in that
//   same state write, unless that side is written already, and the read that finishes its chapter says it waits. His
//   side's own scene (a story chapter with `hisSide`) is written against what he may know, as things stood between them
//   then, from the scene it retells; only he thinks and it has no choice.
// - The art (RouteDeps.art, S/art/expressions.ts createOtomeArt): each beat served queues its speakers' faces; each
//   beat written queues its places and CG (which wait for a tap under Ask before painting, or while the player
//   reviews image prompts); a beat replaced by a rewrite, or removed after it, releases its CG. All of it in the
//   background: the art never holds up or breaks the story.
// - A beat counted as read records its side speakers (S/story/side-cast.ts noteSideSpeakers, one cheap write,
//   no model call), and with Side character sprites on tends their looks and sprites in the background.
// - #2728: while sex scenes go to their own connection (SH/content.ts sexHandoff), a node its plan marked `sex` (a
//   Confrontation or Closer too) is written by that connection (job `sex`), as the lookahead, a retry and a Rewrite
//   write it, and a provider failure names it; every other node goes to the Story connection as before.
// - #2982: a node marked `sex` may carry a key image even when its plan gave it none, while the world has an image
//   connection (S/prompts.ts nodeCgOpen), and that key image is explicit wherever explicitCgAllowed, whatever the
//   writer set, so the Explicit pictures connection paints it when one is chosen.
// - #3169: the node that carries a chapter's animated scene always has a key image, the first frame of its film
//   (S/art/film.ts): its writer places it, and one the writer left out goes on a line in the scene's last third.
import { forgeChoiceLabel } from "@forge-kit/player-choice-text.mjs";
import { forgeNormalizeChoiceBeat, forgePendingChoice } from "@forge-kit/player-choices-server.mjs";
import type { ForgeStoryCancellation } from "@forge-kit/story-cancel-server.mjs";
import { normalizeForgeStoryExpression } from "@forge-kit/story-expressions.mjs";
import type {
  AffectionChange,
  Beat,
  Chapter,
  ChapterContext,
  ChapterNode,
  ChoiceOption,
  Effect,
  ForgeChoice,
  LiId,
  LineEdit,
  ReadResult,
  RunState,
  Segment,
  StanceResult,
  StateUndo,
  Unit,
  World,
} from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import {
  OWN_OPTION,
  RIDDLE_ANSWER_MAX,
  RIDDLE_CHOICE,
  RIDDLE_QUESTION_MAX,
  hisSideKey,
  isSoloMain,
  stageRow,
  type ClimaxEnding,
  type ClimaxMove,
  HIS_SIDE_MIN_STAGE,
} from "../../../../../client/src/features/otome-forge/shared/arcs.js";
import { heldAgainst, type DateScore } from "../../../../../client/src/features/otome-forge/shared/dates.js";
import { placeKey, roomKeys } from "../../../../../client/src/features/otome-forge/shared/places.js";
import { SIDE_WITH_AFFECTION } from "../../../../../client/src/features/otome-forge/shared/economy.js";
import {
  LIMIT_IDS,
  effectiveContent,
  explicitMarkAllowed,
  intimacyOpen,
  sexHandoff,
  videosOn,
  type LimitId,
} from "../../../../../client/src/features/otome-forge/shared/content.js";
import {
  altFormItemId,
  parseAltFormItemId,
} from "../../../../../client/src/features/otome-forge/shared/alternate-form.js";
import { costumeItemId, parseCostumeItemId } from "../../../../../client/src/features/otome-forge/shared/costumes.js";
import {
  FACES,
  MUSIC_MOODS,
  sameName,
  type MusicMood,
} from "../../../../../client/src/features/otome-forge/shared/faces.js";
import { hapticsOn, normalizeHapticCues } from "../../../../../client/src/features/otome-forge/shared/haptics.js";
import { MEMORY_TOKENS_DEFAULT } from "../../../../../client/src/features/otome-forge/shared/memory.js";
import { generateJson, readOrGenerate, runForeground, writerDeclined } from "../generation.js";
import { lateKeyImage } from "../art/cg.js";
import type { OtomeArt } from "../art/expressions.js";
import type { OtomeHaptics } from "../haptics.js";
import { friendCards, friendsHeard } from "./friends.js";
import { fillWhenIntimate } from "../intimacy.js";
import { mentionsPerson } from "../names.js";
import {
  beatMessages,
  chapterCastText,
  chapterNotebooks,
  childNames,
  childrenOfStory,
  childTag,
  childWorld,
  closerMessages,
  confrontationMessages,
  explicitBeat,
  matchesSceneBoundary,
  sceneBoundaries,
  nodeCgOpen,
  prologueEnding,
  type FriendCard,
  type SceneLooks,
} from "../prompts.js";
import { wornLookUrl } from "../schemas/common.js";
import { OtomeForgeError, runNotFound, notFound, conflict, locked, badRequest } from "../http.js";
import { PROLOGUE_KEY, beatId, chapterId, mainChapterKey, runDocTarget, stateId, unitId, worldId } from "../ids.js";
import { remainingProofs } from "../memory/knowledge.js";
import { fitChapterMemory } from "../memory/limit.js";
import { normalizeState, readRun, type RunDocuments } from "../schemas/state.js";
import { normalizeBeat, normalizeChapter } from "../schemas/story.js";
import { normalizeUnit } from "../schemas/unit.js";
import { normalizeWorld } from "../schemas/world.js";
import { withPersonaStoryAbout } from "../setup/cast.js";
import { applyChoiceEffects } from "../state/relationship.js";
import { payClearing, payFriends, readBeatToEnd } from "../state/rewards.js";
import { countedNow, gateShut, healRupture, passGate } from "../state/stages.js";
import { arcCovering, listArcs } from "./arc.js";
import type { ChapterDeps } from "./chapters.js";
import { revealAlternateForm } from "../items/alternate-form.js";
import { namesPerson, noteSideSpeakers, type SideCastDeps } from "./side-cast.js";
import {
  OWN_ANSWER_LABEL,
  type StoryContext,
  chapterContextOf,
  currentContext,
  frozenContext,
  chapterScenes,
  chapterSoFar,
  readBeat,
  readChapter,
  readStorySources,
  recallText,
} from "./canon.js";
import { prologueProblem } from "./prologue.js";
import {
  EVERYDAY,
  ME,
  anyChange,
  beatLooks,
  chapterWardrobe,
  dressRun,
  dressed,
  lookOf,
  offeredLooks,
  withOutfits,
} from "./scene-looks.js";
import { fingerprintOf } from "../memory/recall-index.js";
import { redoUndo, revertUndo, rewriteBlock, stateUndo, type RewriteBlock } from "./rewrite-undo.js";
import {
  afterRound,
  applyConfrontation,
  confrontationLines,
  confrontationMainline,
  confrontationOpponent,
  endingOf,
  climaxSpec,
  normalizeConfrontationReply,
  toConfrontationView,
  type SegmentLists,
} from "./confrontation.js";
import {
  hisSideArc,
  hisSideMomentOf,
  hisSideSource,
  momentCandidate,
  momentChapterKey,
  noteHisSide,
  stateAtMoment,
} from "./his-side.js";
import {
  BEAT_PLACES_MAX,
  BEAT_SEGMENTS_MAX,
  BeatReplySchema,
  ConfrontationReplySchema,
  sideWithCast,
  type BeatReply,
  segmentIndex,
} from "./replies.js";

export interface BeatDeps extends ChapterDeps, Pick<SideCastDeps, "background" | "images" | "cutouts"> {
  /** The run-scoped Cancel (forge-kit story-cancel-server); without one, writes simply run. */
  cancellation?: ForgeStoryCancellation;
  /** The story's art (S/art); without it nothing is painted. */
  art?: OtomeArt;
  /** The toys (S/haptics.ts), whose connected list the scene's prompt names; without it none is named. */
  haptics?: Pick<OtomeHaptics, "devicesText">;
}

/** How a request paints: its debug mode, and whether the player reviews image prompts first (an automatic paint waits). */
export interface PaintMode {
  debugMode: boolean;
  review?: boolean;
}

const SEGMENT_TEXT_MAX = 4000;
const NAME_MAX = 120;
const CG_CAST_MAX = 3;
const EFFECT_TEXT_MAX = 300;

const needsAnswer = () => new OtomeForgeError(409, "Answer this chapter's questions first.", "needs-answer");
/** #2503: the chapter's plan asked something about the protagonist the player has not answered yet. */
const unanswered = (chapter: Chapter) => !!chapter.questions?.some((entry) => !entry.answer);
const ROUTE_LOCKED = "A rupture stands between you: this route chapter waits until it is repaired.";

const str = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const nameKey = (value: unknown, saved?: World["places"]) => {
  const name = str(value, NAME_MAX);
  if (!name) return "";
  // An older story may own two pictures under two spellings. Keep its exact labels distinct.
  if (saved) {
    const key = placeKey(name, saved);
    if (Object.hasOwn(saved, key)) return `saved:${key}`;
  }
  return `room:${roomKeys(name)[0] ?? name}`;
};

// The narrator's reply

/** What normalizing a reply needs to know about the node and its cast. */
export interface BeatContext {
  node: ChapterNode;
  savedPlaces?: World["places"];
  /** A marked scene at the current Explicit Heat, outside a retelling. */
  explicitSources?: readonly string[];
  /**
   * #2982: the node may carry a key image (S/prompts.ts nodeCgOpen): its plan gave it one, or it reaches sex in a world
   * with an image connection. Absent, only while its plan gave it one.
   */
  cgOpen?: boolean;
  /** The world allowed an explicit key image as the beat was written (SH/content.ts explicitMarkAllowed). */
  cgExplicit?: boolean;
  /** Every love interest, so a speaker's name can be matched to his stage. */
  units: ReadonlyArray<Pick<Unit, "id" | "name">>;
  state: RunState;
  last: boolean;
  /** The beat must end on one big choice (a stage-5 route chapter's gate). */
  mustChoose?: boolean;
  /** The beat ends on the arc's riddle (the chapter's last node, S/story/chapters.ts riddleChapter). */
  riddle?: boolean;
  /** A date's beat: one scored choice, no big choice, and a grievance only when the date was planned to go wrong. */
  date?: { goesWrong: boolean };
  /** #2046: a side-with node's love interests (S/story/replies.ts sideWithCast): one small choice, an option backing each. */
  sideWith?: ReadonlyArray<Pick<Unit, "id" | "name">>;
  /** #2155: his side: told from this love interest's point of view, so only he has thoughts, and no choice is offered. */
  pov?: LiId;
  /** The story's haptics are on (SH/haptics.ts hapticsOn): a segment keeps its haptic cues. */
  haptics?: boolean;
  /** #3150: her child friends, by name (S/prompts.ts childNames). */
  children?: readonly string[];
  /** The world's Emotion cues are on: a spoken line keeps its bracketed cues in `voiced`, never in `text`. */
  cues?: boolean;
  /** #2585: the world's Sound cues are on: a narration line keeps its first bracketed cue in `sound`, never in `text`. */
  sounds?: boolean;
}

// Allow minor copying differences. Segmenter also finds words in text written without spaces.
const evidenceText = (text: string) => text.normalize("NFC").trim().toLowerCase().replace(/\s+/gu, " ");
// Some writers fill unused optional strings with blanks.
const hasEvidence = (value: unknown) => (typeof value === "string" ? !!value.trim() : value != null && value !== false);
const words = new Intl.Segmenter(undefined, { granularity: "word" });
function hasPhrase(quote: string) {
  let count = 0;
  for (const word of words.segment(quote)) {
    if (word.isWordLike && ++count === 2) return true;
  }
  return false;
}

interface NormalizeOptions {
  start?: string;
  cgOpen?: boolean;
  context: BeatContext;
  /** Temporary evidence keyed by the displayed lines. Never copy a quote into a saved scene. */
  marks?: Map<Segment, string>;
}

interface BeatBody {
  segments: Segment[];
  places: Array<{ name: string; tags: string }>;
  musicMood: MusicMood;
  cg?: Beat["cg"];
  sexAt?: Beat["sexAt"];
}

/** The reply's places by name (#2710: matched by name alone; no story prompt lists every saved one). */
function declaredPlaces(raw: unknown, saved?: World["places"]) {
  const declared = new Map<string, { name: string; tags: string }>();
  for (const entry of Array.isArray(raw) ? raw : []) {
    if (!entry || typeof entry !== "object") continue;
    const place = entry as Record<string, unknown>;
    const name = str(place.name, NAME_MAX);
    const key = nameKey(name, saved);
    const known = declared.get(key);
    if (name && !known?.tags) declared.set(key, { name: known?.name ?? name, tags: str(place.tags, 600) });
  }
  return declared;
}

/**
 * The love interest a speaker name belongs to, or undefined (the protagonist, a minor character, narration): his whole
 * name or his first name, as the reader matches it (SH/faces.ts sameName).
 */
function speakerLi(context: BeatContext, speaker: string) {
  return context.units.find((unit) => sameName(speaker, unit.name));
}

/** A love interest present in the node, named by id or, failing that, by name (as a speaker is); else undefined. */
function presentLi(context: BeatContext, value: unknown): LiId | undefined {
  const key = str(value, NAME_MAX);
  const present = context.units.filter((unit) => context.node.cast.includes(unit.id));
  return (present.find((unit) => unit.id === key) ?? present.find((unit) => sameName(key, unit.name)))?.id;
}

/** The love interests a segment's raw `exits` names (#2024), as their ids, by id or name; anyone else is dropped. */
function exitsOf(context: BeatContext, raw: unknown): LiId[] {
  const ids = new Set<LiId>();
  for (const value of Array.isArray(raw) ? raw : [raw]) {
    const name = str(value, NAME_MAX);
    const li = name ? (context.units.find((unit) => unit.id === name) ?? speakerLi(context, name)) : undefined;
    if (li) ids.add(li.id);
  }
  return [...ids];
}

/** A thought line of a love interest still behind their mask (stage 1). His side (pov) keeps its own rule. */
function maskedThought(context: BeatContext, raw: unknown): boolean {
  if (context.pov || !raw || typeof raw !== "object") return false;
  const segment = raw as Record<string, unknown>;
  if (segment.thought !== true && segment.thought !== "true") return false;
  const li = speakerLi(context, str(segment.speaker, NAME_MAX));
  return !!li && (context.state.lis[li.id]?.stage ?? 1) < 2;
}

/** The least length (letters and digits) a line needs for a longer one that starts with it to count as its repeat. */
const REPEAT_MIN = 12;
/** How much of the longer line the shorter must be for it to count as a repeat: one of a few words added at its end. */
const REPEAT_SHARE = 0.85;

/**
 * How a line's cues of at most `max` characters between their brackets are read: `each` is one cue with the blanks
 * before it and any punctuation right after it, `first` a line's first cue and the words between its brackets, `opens`
 * a cue that opens the line.
 */
const cuesUpTo = (max: number) => {
  const words = String.raw`[^\[\]\n]{1,${max}}`;
  return {
    each: new RegExp(String.raw`[ \t]*\[${words}\]([.!?,;:…]*)`, "gu"),
    first: new RegExp(String.raw`\[(${words})\]`, "u"),
    opens: new RegExp(String.raw`^\s*\[${words}\]`, "u"),
  };
};

/**
 * A delivery cue in a spoken line ("[hushed whisper]", "[gasps]"), written when the world's Emotion cues are
 * on. The voice model performs it; the reader never shows it (withoutCues).
 */
const CUES = cuesUpTo(80);

/**
 * #2585: a sound cue in narration ("[rain against the window]"), written when the world's Sound cues are on: the
 * reader plays its words as a sound effect (soundCue) and never shows it either. It says what the sound is and what
 * makes it, so it runs longer than a delivery cue; S/schemas/story.ts SegmentSchema keeps `sound` to this length.
 * ponytail: a cue longer than this stays in the narration and plays nothing; raise it, and the schema with it, if
 * writers run past it.
 * #2587: a goodnight reads every bracket of its lines at this length (S/home/goodnight.ts), a sound's or a delivery
 * cue's, so no line it shows keeps one.
 */
const SOUND_CUE_MAX = 200;
export const SOUND_CUES = cuesUpTo(SOUND_CUE_MAX);

/**
 * #2585: the words of a line's first sound cue, as a narration line's `sound` keeps them: trimmed, every run of blanks
 * one space. "" when the line has no cue, or its first one holds only blanks; a later cue of the line is never read.
 */
export const soundCue = (text: string) => (SOUND_CUES.first.exec(text)?.[1] ?? "").replace(/\s+/gu, " ").trim();

/**
 * #2610: the mark a delivery cue after a line's last words stands for when those words end with none ("…on the clear
 * understanding that [breaks off]"): an ellipsis for a cue that trails, fades or pauses, a dash for one that breaks or
 * cuts the line off, stops the speaker short or interrupts them, or either mark written inside the brackets. "" for any
 * other cue ("[gasps]", "[laughs it off]", "[stops smiling]").
 * ponytail: English cue words only, as the Emotion cues rule asks for; add a word here if models close lines with others.
 */
const closingMark = (cue: string) =>
  /trail|fad(?:e|ing)|paus|…|\.{3}/iu.test(cue)
    ? "…"
    : /\b(?:break|broke|cut)\w*\s+(?:\w+\s+)?off\b|\bstop\w*\s+(?:short|\w+sel(?:f|ves))\b|interrupt|[—–]/iu.test(cue)
      ? "—"
      : "";

/**
 * The line as shown: its cues dropped. Punctuation right after a cue (or a run of them) stays only when the words before
 * it need it ("No [whispers]..." keeps its dots; "Dottore. [gasps] [moans]." loses the second full stop). A cue between
 * two words with no space leaves one; a cue between dashes leaves one dash. #2585: `sound` drops a narration line's
 * sound cues, at their own length (SOUND_CUES). #2610: read as delivery cues (`delivery`, unless they are sounds), the
 * cues after the line's last words leave the mark they stand for when those words end with none (closingMark).
 */
export function withoutCues(text: string, sound = false, delivery = !sound): string {
  const cues = sound ? SOUND_CUES : CUES;
  let shown = "";
  let at = 0;
  let closing = "";
  for (const match of text.matchAll(cues.each)) {
    const index = match.index ?? 0;
    if (text.slice(at, index).trim()) closing = "";
    shown += text.slice(at, index);
    at = index + match[0].length;
    if (delivery) closing ||= closingMark(match[0]);
    const after = match[1] ?? "";
    const before = shown.trimEnd();
    const next = text.slice(at);
    if (after && before && !/[.!?,;:…—–-]$/u.test(before)) shown = before + after;
    else if (/[—–-]$/u.test(before) && /^\s*[—–-]/u.test(next)) {
      // "I—[gasps]—can't": the second dash goes with the cue.
      shown = before;
      at += next.length - next.replace(/^\s*[—–-]/u, "").length;
    } else if (/\S$/u.test(shown) && /^[^\s.!?,;:…—–-]/u.test(next)) shown += " ";
  }
  const tail = text.slice(at);
  shown = (shown + tail).replace(/ {2,}/gu, " ");
  // Punctuation left at the start goes only when a cue opened the line ("[softly] , you came back."); a line's own
  // opening stays, there too: "…and then [sighs] nothing." and "[whispers] …and then I" keep their ellipsis (or dash).
  shown = (cues.opens.test(text) ? shown.replace(/^\s*(?:[,;:!?]|\.(?!\.))*\s*/u, "") : shown).trim();
  return closing && !tail.trim() && /[\p{L}\p{N}]$/u.test(shown) ? shown + closing : shown;
}

/** A line's letters and digits, lower case: what two lines are compared by (spaces, punctuation and cues aside). */
const lineKey = (value: unknown) =>
  withoutCues(str(value, SEGMENT_TEXT_MAX))
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");

/**
 * True when `text` repeats `before`: the same words, or one of them the other with a few words more at its end ("…and
 * swings." then "…and swings there."). The model sometimes writes a line twice in a row.
 */
export function repeatsLine(before: unknown, text: unknown): boolean {
  const a = lineKey(before);
  const b = lineKey(text);
  if (!a || !b) return false;
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= REPEAT_MIN && long.startsWith(short) && short.length >= long.length * REPEAT_SHARE;
}

/** A raw segment's fields, or null for one that is not an object. */
const rawSegment = (value: unknown) => (value && typeof value === "object" ? (value as Record<string, unknown>) : null);

/**
 * True when `segment` repeats the line before it (`previous`, a raw segment of the same list, or the text of the choice
 * option's selection just before its branch): the same speaker, both thoughts or neither, and the same words
 * (repeatsLine). A selection is compared by its words only, as the kit tells it never to be the branch's first line.
 */
function repeatsPrevious(previous: unknown, segment: unknown): boolean {
  const line = rawSegment(segment);
  if (!line) return false;
  if (typeof previous === "string") return repeatsLine(previous, line.text);
  const before = rawSegment(previous);
  if (!before) return false;
  const thought = (value: Record<string, unknown>) => value.thought === true || value.thought === "true";
  return (
    lineKey(before.speaker) === lineKey(line.speaker) &&
    thought(before) === thought(line) &&
    repeatsLine(before.text, line.text)
  );
}

/**
 * The list without the thought lines of love interests still behind their mask: the model sometimes writes one anyway,
 * and only that line goes, instead of the whole reply. #2306: also without a line that repeats the one kept before it
 * (repeatsPrevious), the first line compared with `after` (a branch's option selection) when there is one; a repeat is
 * kept when it is the list's only line, as a branch needs one. `at` maps an index into the list as written to the list
 * kept: it moves back past each dropped line, and an index on a dropped line moves to the line before it (0 at the least).
 */
export function withoutMaskedThoughts(
  context: BeatContext,
  raw: unknown,
  { after }: { after?: string } = {},
): { segments: unknown; at(index: unknown): unknown } {
  const dropped: number[] = [];
  if (Array.isArray(raw)) {
    // The masked thoughts go first, so a repeat is dropped only while another line that stays is left (#2307).
    const masked = new Set(raw.flatMap((segment, index) => (maskedThought(context, segment) ? [index] : [])));
    let staying = raw.length - masked.size;
    let previous: unknown = after?.trim() ? after : undefined;
    raw.forEach((segment, index) => {
      if (masked.has(index)) dropped.push(index);
      else if (previous !== undefined && staying > 1 && repeatsPrevious(previous, segment)) {
        dropped.push(index);
        staying -= 1;
      } else previous = segment;
    });
  }
  if (!dropped.length) return { segments: raw, at: (index) => index };
  return {
    segments: (raw as unknown[]).filter((_, index) => !dropped.includes(index)),
    at: (index) => {
      const n = typeof index === "string" && index.trim() ? Number(index) : index;
      if (typeof n !== "number" || !Number.isInteger(n)) return index;
      const before = dropped.filter((at) => at < n).length + (dropped.includes(n) ? 1 : 0);
      return Math.max(0, n - before);
    },
  };
}

/**
 * Why the reply's thoughts break the rules (two of a love interest's in one scene; in his side, anyone's thought but his),
 * or "". A masked love interest's thought is dropped before this (withoutMaskedThoughts). `counts` holds each love
 * interest's thoughts read on the way to these segments, and gets theirs added.
 */
function thoughtProblem(context: BeatContext, segments: unknown[], counts = new Map<string, number>()): string {
  for (const raw of segments) {
    if (!raw || typeof raw !== "object") continue;
    const segment = raw as Record<string, unknown>;
    if (segment.thought !== true && segment.thought !== "true") continue;
    const li = speakerLi(context, str(segment.speaker, NAME_MAX));
    // #2155: his thoughts, as many as the scene needs. A thought with no speaker is the protagonist's
    // (C/lib/reader-state.ts), so it is refused too.
    if (context.pov) {
      if (li?.id === context.pov) continue;
      const name = context.units.find((unit) => unit.id === context.pov)?.name ?? "the love interest";
      return `only ${name} thinks in this scene: every thought line has "speaker" set to ${name}, and nobody else, the protagonist included, has one`;
    }
    if (!li) continue;
    counts.set(li.id, (counts.get(li.id) ?? 0) + 1);
    if (counts.get(li.id)! > 1) return `${li.name} may have at most one thought line in this scene`;
  }
  return "";
}

/**
 * One segment list (the mainline, or a choice's branch) in its saved shape, GF's normalizer reduced to Otome's needs:
 * text required, faces only on a speaker's line, exits only for known love interests, places resolved and carried over
 * (at most four in a beat), and the music cue and CG brief on the mainline. Null when nothing usable is left.
 */
export function normalizeBeatBody(raw: unknown, options: NormalizeOptions): BeatBody | null {
  if (!raw || typeof raw !== "object") return null;
  const reply = raw as Record<string, unknown>;
  if (!Array.isArray(reply.segments) || !reply.segments.length) return null;
  const declared = declaredPlaces(reply.places, options.context.savedPlaces);
  const used = new Map<string, { name: string; tags: string }>();
  const resolve = (value: unknown) => {
    const key = nameKey(value, options.context.savedPlaces);
    if (!key) return "";
    const place = declared.get(key) ?? { name: str(value, NAME_MAX), tags: "" };
    const known = used.get(key);
    if (known) return known.name;
    if (used.size >= BEAT_PLACES_MAX) return "";
    used.set(key, place);
    return place.name;
  };
  // The place it opens in counts only once a line falls back to it: a scene that names its own place first never lists
  // (or pays to paint) the planned one.
  let place = "";
  const segments: Segment[] = [];
  // An empty segment is skipped, as GF's normalizer does; with choices the kit then refuses the beat, since every `at`
  // counts the reply's own segments.
  for (const entry of reply.segments) {
    if (!entry || typeof entry !== "object") continue;
    const source = entry as Record<string, unknown>;
    const written = str(source.text, SEGMENT_TEXT_MAX);
    if (!written) continue;
    const { cues, sounds } = options.context;
    const speaker = str(source.speaker, NAME_MAX);
    const thought = source.thought === true || source.thought === "true";
    // #2585: with Sound cues on, narration's cues are sound cues, read at their own length.
    const soundLine = !!sounds && !speaker && !thought;
    // A line that is only a cue ("[gasps]") stays a line, shown as "…", so no choice's `at` moves.
    const cued = !!(cues || sounds) && (soundLine ? SOUND_CUES : CUES).first.test(written);
    const text = cued ? withoutCues(written, soundLine) || "…" : written;
    const segment: Segment = { speaker, text };
    if (options.marks && hasEvidence(source.intimate)) {
      const quote = typeof source.intimate === "string" ? evidenceText(source.intimate) : "";
      options.marks.set(segment, /\p{L}/u.test(quote) && evidenceText(text).includes(quote) ? quote : "");
    }
    if (thought) segment.thought = true;
    // Narration and thoughts are never voiced, so their cues are only dropped.
    if (cued && cues && speaker && !thought) segment.voiced = written;
    // #2585: narration keeps its first cue's words as its sound. A spoken line or a thought never has one: with only
    // Sound cues on, a cue written there is dropped.
    const sound = cued && soundLine ? soundCue(written) : "";
    if (sound) segment.sound = sound;
    const expression = segment.speaker ? normalizeForgeStoryExpression(source.expression, FACES) : "";
    if (expression) segment.expression = expression as Segment["expression"];
    const exits = exitsOf(options.context, source.exits);
    if (exits.length) segment.exits = exits;
    // A cue that cannot be read is left out, never the line it is on (a lost line would move every choice's `at`).
    const haptic = options.context.haptics ? normalizeHapticCues(source.haptic) : [];
    if (haptic.length) segment.haptic = haptic;
    place = resolve(source.place) || place || (options.start ? resolve(options.start) : "");
    if (place) segment.place = place;
    segments.push(segment);
  }
  if (!segments.length || segments.length > BEAT_SEGMENTS_MAX * 2) return null;
  const mood = (MUSIC_MOODS as readonly unknown[]).includes(reply.musicMood)
    ? (reply.musicMood as MusicMood)
    : options.context.node.kind === "confrontation"
      ? "tense"
      : "tender";
  const body: BeatBody = { segments, places: [...used.values()], musicMood: mood };
  const cg = reply.cg as Record<string, unknown> | undefined;
  // The scene writer only marks the key image; its prompt is written from the scene (S/art/cg.ts).
  // Only a mark with the segment it opens on is one: an empty {} or [], or an `at` of null, is no key image, and
  // pays for nothing.
  const at = cg && typeof cg === "object" && !Array.isArray(cg) ? segmentIndex(cg.at) : Number.NaN;
  if (options.cgOpen && cg && Number.isInteger(at)) {
    body.cg = {
      at: Math.max(0, Math.min(segments.length - 1, at)),
      cast: (Array.isArray(cg.cast) ? cg.cast : [])
        .map((name) => str(name, NAME_MAX))
        .filter(Boolean)
        .slice(0, CG_CAST_MAX),
      // #2982: a node that reaches sex paints its key image explicit wherever the world allows one.
      ...(options.context.cgExplicit && (cg.explicit === true || options.context.node.sex === true)
        ? { explicit: true as const }
        : {}),
    };
  }
  return body;
}

type NormalizedBeat = BeatBody & { choices: ForgeChoice[]; sideWith?: Beat["sideWith"]; riddle?: Beat["riddle"] };

/** Letters that keep no accent to strip (ł is no l with a mark), as their plain spelling. */
const PLAIN_LETTERS: Record<string, string> = {
  ł: "l",
  đ: "d",
  ð: "d",
  ø: "o",
  ħ: "h",
  ı: "i",
  ß: "ss",
  æ: "ae",
  œ: "oe",
  þ: "th",
};

/**
 * A riddle's answer as it is compared: case, accents and anything but letters and digits never count, so "NOZKA" and
 * "nóżka." are "nozka".
 */
export const riddleKey = (word: string) =>
  word
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[łđðøħıßæœþ]/gu, (letter) => PLAIN_LETTERS[letter]!)
    .replace(/[^\p{L}\p{N}]/gu, "");

/** One word: no space inside it, and something left to compare. */
const oneWord = (word: string) => !/\s/u.test(word.trim()) && !!riddleKey(word);

/**
 * The reply's riddle as the beat keeps it, and its choice: a big choice with no offered options on the last segment,
 * answered through Write your own… (chooseOption), in place of any choice the reply put there. Or why it is refused.
 */
function riddleOf(reply: BeatReply, beat: NormalizedBeat): NormalizedBeat | string {
  const raw = (reply.riddle ?? {}) as { question?: unknown; answer?: unknown };
  const question = typeof raw.question === "string" ? raw.question.trim().slice(0, RIDDLE_QUESTION_MAX) : "";
  const answer = typeof raw.answer === "string" ? raw.answer.trim() : "";
  if (!question || !oneWord(answer) || answer.length > RIDDLE_ANSWER_MAX) {
    return 'this node ends on the riddle: add "riddle": {"question": "...", "answer": "..."}, its answer ONE word';
  }
  const at = beat.segments.length - 1;
  // A stored beat keeps three choices (S/schemas/story.ts normalizeBeat), so at most two small ones go before it.
  const choices = beat.choices.filter((choice) => choice.kind !== "big" && choice.at !== at).slice(0, 2);
  return {
    ...beat,
    choices: [...choices, { id: RIDDLE_CHOICE, kind: "big", at, options: [] }],
    riddle: { question, answer },
  };
}

/**
 * The reply with every masked love interest's thought line, and (#2306) every line that repeats the one before it,
 * dropped (withoutMaskedThoughts), from its segments and each choice's branches (whose first line is compared with the
 * option's selection), and the choices' and the CG's `at` moved to match.
 */
function unmasked(reply: BeatReply, context: BeatContext): BeatReply {
  const main = withoutMaskedThoughts(context, reply.segments);
  const record = (value: unknown) => (value && typeof value === "object" ? (value as Record<string, unknown>) : null);
  const choices = Array.isArray(reply.choices)
    ? reply.choices.map((raw) => {
        const choice = record(raw);
        if (!choice) return raw;
        const options = Array.isArray(choice.options)
          ? choice.options.map((option) => {
              const fields = record(option);
              const selection = rawSegment(fields?.selection)?.text;
              return fields
                ? {
                    ...fields,
                    segments: withoutMaskedThoughts(context, fields.segments, {
                      ...(typeof selection === "string" ? { after: selection } : {}),
                    }).segments,
                  }
                : option;
            })
          : choice.options;
        return { ...choice, at: main.at(choice.at), options };
      })
    : reply.choices;
  // An array is no mark, and a mark without a segment index keeps none (normalizeBeatBody then drops it).
  const cg = Array.isArray(reply.cg) ? null : record(reply.cg);
  return {
    ...reply,
    segments: main.segments as unknown[],
    choices,
    ...(cg ? { cg: { ...cg, at: Number.isInteger(segmentIndex(cg.at)) ? main.at(cg.at) : undefined } } : {}),
  };
}

/** Every line a reply holds: its mainline and each choice's branches (what unmasked may drop from). */
function lineCount(reply: BeatReply): number {
  const length = (value: unknown) => (Array.isArray(value) ? value.length : 0);
  const options = (choice: unknown) => (choice as { options?: unknown } | null)?.options;
  return (
    length(reply.segments) +
    (Array.isArray(reply.choices) ? reply.choices : []).reduce<number>(
      (sum, choice) =>
        sum +
        (Array.isArray(options(choice)) ? (options(choice) as unknown[]) : []).reduce<number>(
          (inner, option) => inner + length((option as { segments?: unknown } | null)?.segments),
          0,
        ),
      0,
    )
  );
}

/**
 * #3150: why a scene cannot be this one ("" when it can): it reaches sex, or its key image is explicit, and a child
 * friend speaks in it, is named by a line of it or by what it offers (`offered`: a choice, a riddle), or is in that
 * image. Any other scene a child speaks in loses its haptic cues.
 */
export function childSceneProblem(
  { node, children = [] }: Pick<BeatContext, "node" | "children">,
  lines: readonly Segment[],
  cg: Beat["cg"],
  offered: ReadonlyArray<string | undefined> = [],
): string {
  const child = (name: string) => children.find((entry) => namesPerson(name, entry));
  const speaker = lines.map((line) => child(line.speaker)).find(Boolean);
  if (node.sex || node.intimate || cg?.explicit) {
    const said = [...lines.map((line) => line.text), ...offered, cg?.brief].join("\n");
    const here =
      speaker ?? (cg?.cast ?? []).map(child).find(Boolean) ?? children.find((name) => mentionsPerson(said, name));
    if (here)
      return `${here} is a child and can never be in a scene that reaches sex or has an explicit key image: write it without ${here}, who does not speak, is not there and is not spoken or thought of`;
  }
  if (speaker) for (const line of lines) delete line.haptic;
  return "";
}

/** The reply as a beat body with its choices, or the reason it is refused (the repair turn names it). */
export function normalizeBeatReply(written: BeatReply, context: BeatContext): NormalizedBeat | string {
  const reply = unmasked(written, context);
  // One thought per love interest on the path with the most of them: the mainline, then in each choice (every one
  // is played) the option that holds the most.
  let counts = new Map<string, number>();
  const thoughts = thoughtProblem(context, reply.segments, counts);
  if (thoughts) return thoughts;
  // His side offers no choice (#2155): its options are dropped, so their thoughts never count.
  for (const choice of !context.pov && Array.isArray(reply.choices) ? reply.choices : []) {
    const most = new Map(counts);
    for (const option of Array.isArray((choice as { options?: unknown })?.options)
      ? (choice as { options: unknown[] }).options
      : []) {
      const segments = (option as { segments?: unknown })?.segments;
      const own = new Map(counts);
      const problem = Array.isArray(segments) ? thoughtProblem(context, segments, own) : "";
      if (problem) return problem;
      for (const [li, count] of own) most.set(li, Math.max(most.get(li) ?? 0, count));
    }
    counts = most;
  }
  // The kit says which rule the reply broke, so the repair turn names it. A reply that broke a rule the old
  // note did not list (an "at" past the last segment, a fifth place, a big choice before the last beat) came back
  // broken the same way, and the scene failed.
  let refused = "";
  const marks = context.explicitSources ? new Map<Segment, string>() : undefined;
  const beat = forgeNormalizeChoiceBeat(
    reply,
    { start: context.node.place, cgOpen: context.cgOpen ?? !!context.node.cg, context, marks } as NormalizeOptions,
    normalizeBeatBody,
    {
      enabled: !context.pov,
      terminal: context.last && !context.date,
      label: forgeChoiceLabel,
      reject: (why) => (refused = why),
    },
  );
  if (!beat) {
    // Review of #2339: the kit counts the lines kept, so after a dropped repeat or masked thought
    // its numbers are not the model's own; the note says so. His side's prompt has no PLAYER CHOICES rules to point to.
    const removed = lineCount(written) - lineCount(reply);
    return [
      refused || "the segments or choices did not follow the format",
      context.pov ? "" : " (see the PLAYER CHOICES rules)",
      removed > 0
        ? `. Before this check, ${removed} line(s) you wrote were removed (a line that repeats the one before it, the same words or the same start with a few words more${context.pov ? "" : ", or a thought of a love interest who is still masked"}), and any segment number above counts the lines without them: leave such lines out`
        : "",
    ].join("");
  }
  const choices = (beat.choices ?? []) as ForgeChoice[];
  // The protagonist's own words are shown, never voiced: a cue there is only dropped (#2325), with Sound
  // cues on too (#2585).
  if (context.cues || context.sounds) {
    for (const choice of choices) {
      for (const option of choice.options) {
        option.text = withoutCues(option.text) || option.text;
        option.selection = { ...option.selection, text: withoutCues(option.selection.text) || option.selection.text };
      }
    }
  }
  if (context.mustChoose && !choices.some((choice) => choice.kind === "big")) {
    return "this node must end on ONE big choice (see the PLAYER CHOICES rules for a big choice)";
  }
  const dateProblem = context.date ? dateChoiceProblem(reply, choices) : "";
  if (dateProblem) return dateProblem;
  const sideWith = context.sideWith ? readSideWith(reply, choices, context) : undefined;
  if (typeof sideWith === "string") return sideWith;
  const body: NormalizedBeat = { ...beat, choices, ...(sideWith ? { sideWith } : {}) };
  const result = context.riddle ? riddleOf(reply, body) : body;
  if (typeof result === "string") return result;
  // #3150: what the player reads: the choices a riddle left, and the riddle.
  const branchLines = result.choices.flatMap((choice) => choice.options.flatMap((option) => option.segments));
  const offered = result.choices.flatMap((choice) =>
    choice.options.flatMap((option) => [option.text, option.selection?.text]),
  );
  const childProblem = childSceneProblem(context, [...result.segments, ...branchLines], result.cg, [
    ...offered,
    result.riddle?.question,
    result.riddle?.answer,
  ]);
  if (childProblem) return childProblem;
  if (!marks || !context.explicitSources) return result;
  if (hasEvidence(reply.limited)) {
    if (!matchesSceneBoundary(reply.limited, context.explicitSources)) {
      return 'for a changed plan, "limited" must quote the complete applicable limit or player decision. Respect the boundary. Do not cite unrelated details';
    }
    if (marks.size) return "a limited scene cannot include intimate segments. Honour the limit or choice";
    // A boundary or a changed choice displaced this scene. The old plan cannot authorize its picture.
    delete result.cg;
    return result;
  }
  // Check only lines the player can read, after cue removal and any choices displaced by a riddle.
  // Two mutually exclusive branches cannot supply a line each.
  const quotes = (lines: Segment[]) => lines.flatMap((line) => marks.get(line) || []);
  const main = quotes(result.segments);
  const branches = result.choices.flatMap((choice) => choice.options.map((option) => quotes(option.segments)));
  const branched = branches.some((path) => path.length);
  if (main.length && branched)
    return "when sex depends on a choice, put it only in the branch that chooses it, never on the shared path";
  const paths = branched ? branches.filter((path) => path.length) : [main];
  if (paths.some((path) => path.length < 2 || !path.some(hasPhrase)) || [...marks.values()].includes("")) {
    return 'on at least two segments showing the act itself, copy a short action phrase or the whole line into "intimate". Keep them together on the same path. If a limit or choice prevents it, honour it and quote the full decision in "limited" instead';
  }
  // Every Date has exactly one scored choice. A routine pick must not silently skip the entire scene.
  if (context.date) {
    const choice = Array.isArray(reply.choices) ? reply.choices[0] : undefined;
    const consent = choice?.consent === true || choice?.consent === "true";
    const optional = branched && branches.some((path) => !path.length);
    if (consent !== optional) {
      return 'keep the planned scene on the shared path for an ordinary Date choice. If the choice decides whether to proceed, set "consent": true on it and include both an accepting and a declining path. Respect any refusal';
    }
  }
  // #3154: a picture the player asks for is explicit only from these lines on.
  result.sexAt = [
    ...result.segments.flatMap((line, at) => (marks.has(line) ? [{ at }] : [])),
    ...result.choices.flatMap((choice) =>
      choice.options.flatMap((option) =>
        option.segments.flatMap((line, index) =>
          marks.has(line) ? [{ at: choice.at, branch: { choice: choice.id, option: option.id, step: index + 1 } }] : [],
        ),
      ),
    ),
  ];
  // A shared image would show the unchosen branch to players who declined.
  if (branched && result.cg?.explicit) delete result.cg;
  return result;
}

/**
 * #2509: the reply's `wear` as the beat keeps it: who changes into which of their offered looks, by look id. Names are
 * matched as the riddle's answer is (case, accents and punctuation never count, nor the list's "(underwear)" tag copied
 * after one); an unknown person or look, someone not in the node, or a look they already wear is dropped. Never a
 * reason to refuse the scene.
 */
function wearOf(
  raw: unknown,
  wearers: ReadonlyArray<{ who: string; name: string; looks: ReadonlyArray<{ id: string; name: string }> }>,
  now: Readonly<Record<string, string>>,
): Record<string, string> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const wear: Record<string, string> = {};
  for (const [name, look] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof look !== "string" || !riddleKey(look)) continue;
    const wearer = wearers.find((entry) => riddleKey(entry.name) === riddleKey(name));
    const trimmed = look.trim();
    const isAltTagged = /\s*\(alternate form\)$/i.test(trimmed);
    const isUnderwearTagged = /\s*\(underwear\)$/i.test(trimmed);
    const stripped = riddleKey(trimmed.replace(/\s*\((?:underwear|alternate form)\)$/i, ""));
    // #2646: resolve tagged alternate form / underwear by ID before general name lookup so a form named "everyday"
    // does not collide with BASE_LOOK.
    const id =
      (isAltTagged
        ? wearer?.looks.find((entry) => parseAltFormItemId(entry.id) !== null && riddleKey(entry.name) === stripped)?.id
        : isUnderwearTagged
          ? wearer?.looks.find(
              (entry) => parseCostumeItemId(entry.id)?.costume === "underwear" && riddleKey(entry.name) === stripped,
            )?.id
          : undefined) ?? wearer?.looks.find((entry) => riddleKey(entry.name) === stripped)?.id;
    if (wearer && id && id !== lookOf(now, wearer.who)) wear[wearer.who] = id;
  }
  return Object.keys(wear).length ? wear : undefined;
}

/** P6's segment rules, lent to P12 (S/story/confrontation.ts normalizes each of its lists with them). */
export function segmentLists(context: BeatContext): SegmentLists {
  return {
    nameKey: (name) => nameKey(name, context.savedPlaces),
    list: (raw, start) => normalizeBeatBody(raw, { start, context }),
    shown: (text) => (context.cues || context.sounds ? withoutCues(text) || text : text),
    thoughts: (raw, counts) => thoughtProblem(context, raw, counts),
    unmask: (raw) => withoutMaskedThoughts(context, raw),
  };
}

/** A score as stored: 1, 0 or −1; anything else (missing, a word, 2) is null. */
function readScore(value: unknown): DateScore | null {
  const number = typeof value === "string" && value.trim() ? Number(value) : value;
  return number === 1 || number === 0 || number === -1 ? number : null;
}

/** The raw options of the reply's choice `choice-<c+1>`, by index. */
function rawOptionsOf(reply: BeatReply, c: number): unknown[] {
  const raw = Array.isArray(reply.choices) ? reply.choices[c] : undefined;
  const options = (raw as { options?: unknown } | undefined)?.options;
  return Array.isArray(options) ? options : [];
}

/** Why a date beat's choices break the date's rules (exactly one small choice, every option scored, one scoring 1). */
function dateChoiceProblem(reply: BeatReply, choices: readonly ForgeChoice[]): string {
  if (choices.length !== 1 || choices[0]!.kind !== "small") {
    return "a date's beat needs exactly ONE small choice (2 to 4 options), never more and never a big one";
  }
  const scores = rawOptionsOf(reply, 0).map((option) => readScore((option as { score?: unknown } | null)?.score));
  if (scores.length !== choices[0]!.options.length || scores.some((score) => score === null)) {
    return 'every option of the date\'s choice needs a "score" of 1, 0 or -1';
  }
  if (!scores.includes(1)) return "at least one option of the date's choice must score 1 (something they would love)";
  return "";
}

/**
 * #2046: a side-with beat's choice and whom each option backs, read from the raw reply at the indexes the kit numbered
 * them by; or why the reply breaks its rules (exactly one choice carries "backs", a small one, with one option per love
 * interest present, each backing a different one of them).
 */
function readSideWith(
  reply: BeatReply,
  choices: readonly ForgeChoice[],
  context: BeatContext,
): NonNullable<Beat["sideWith"]> | string {
  const side = context.sideWith ?? [];
  const rule = `this node is a side-with scene: it needs ONE small choice with exactly ${side.length} options, one per love interest present (${side.map((unit) => unit.name).join(", ")}), each with "backs" set to the id of the one it sides with`;
  // A choice counts only when an option names someone: an empty "backs" (null, "") on another choice's options is noise.
  const marked = (Array.isArray(reply.choices) ? reply.choices : []).flatMap((_, c) =>
    rawOptionsOf(reply, c).some((option) => str((option as { backs?: unknown } | null)?.backs, NAME_MAX)) ? [c] : [],
  );
  if (marked.length !== 1)
    return `${rule}; ${marked.length ? 'only one choice may carry "backs"' : 'no option carries "backs"'}`;
  const c = marked[0]!;
  const choice = choices.find((entry) => entry.id === `choice-${c + 1}`);
  if (choice?.kind !== "small") return `${rule}; that choice must be a small one`;
  const backs: Record<string, LiId> = {};
  for (const [o, option] of rawOptionsOf(reply, c).entries()) {
    const li = presentLi(context, (option as { backs?: unknown } | null)?.backs);
    if (!li || Object.values(backs).includes(li)) {
      return `${rule}; option ${o + 1} must back a love interest present that no other option backs`;
    }
    backs[`option-${o + 1}`] = li;
  }
  const missing = side.filter((unit) => !Object.values(backs).includes(unit.id)).map((unit) => unit.name);
  if (missing.length) return `${rule}; missing: ${missing.join(", ")}`;
  return { choice: choice.id, backs };
}

/** A date beat's hidden scores, read from the raw reply at the indexes the kit numbered the choices and options by. */
export function scoresOf(reply: BeatReply, choices: readonly ForgeChoice[]): NonNullable<Beat["scores"]> {
  const scores: NonNullable<Beat["scores"]> = {};
  for (const [c, choice] of choices.entries()) {
    if (choice.id !== `choice-${c + 1}`) continue;
    const raw = rawOptionsOf(reply, c);
    const own: Record<string, DateScore> = {};
    for (const option of choice.options) {
      const index = Number(/^option-(\d+)$/.exec(option.id)?.[1] ?? 0) - 1;
      own[option.id] = readScore((raw[index] as { score?: unknown } | undefined)?.score) ?? 0;
    }
    scores[choice.id] = own;
  }
  return scores;
}

const unitSign = (value: unknown): -1 | 0 | 1 => {
  const number = Number(value);
  return number > 0 ? 1 : number < 0 ? -1 : 0;
};

/**
 * Each option's effects, read from the raw reply at the indexes the kit numbered the choices and options by. Only love
 * interests present in the node, trust and tension as −1/0/1, a grievance with text, a disclosure, and a resolve only
 * for a grievance the node may resolve; an option with nothing left has no entry.
 */
export function effectsOf(reply: BeatReply, choices: readonly ForgeChoice[], context: BeatContext): Beat["effects"] {
  const resolvable = new Set(context.node.resolves ?? []);
  const result: Beat["effects"] = {};
  const rawChoices = Array.isArray(reply.choices) ? reply.choices : [];
  for (const [c, rawChoice] of rawChoices.entries()) {
    const choice = choices.find((entry) => entry.id === `choice-${c + 1}`);
    const rawOptions = (rawChoice as { options?: unknown })?.options;
    if (!choice || !Array.isArray(rawOptions)) continue;
    for (const [o, rawOption] of rawOptions.entries()) {
      const optionId = `option-${o + 1}`;
      const rawEffects = (rawOption as { effects?: unknown })?.effects;
      if (!choice.options.some((option) => option.id === optionId) || !Array.isArray(rawEffects)) continue;
      const effects: Effect[] = [];
      for (const raw of rawEffects.slice(0, 6)) {
        if (!raw || typeof raw !== "object") continue;
        const source = raw as Record<string, unknown>;
        const target = presentLi(context, source.li);
        if (!target) continue;
        const effect: Effect = { li: target };
        const trust = unitSign(source.trust);
        const tension = unitSign(source.tension);
        if (trust) effect.trust = trust;
        if (tension) effect.tension = tension;
        const grievance = source.grievance as Record<string, unknown> | undefined;
        const grievanceText = str(grievance?.text, EFFECT_TEXT_MAX);
        // A date opens a grievance only when it was planned to go wrong, and never more than a minor one.
        const mayOpen = !context.date || context.date.goesWrong;
        if (mayOpen && grievanceText && (grievance?.by === "li" || grievance?.by === "protagonist")) {
          const severity =
            !context.date && ["minor", "major", "rupture"].includes(grievance.severity as string)
              ? (grievance.severity as "minor" | "major" | "rupture")
              : "minor";
          effect.grievance = { by: grievance.by, text: grievanceText, severity };
        }
        const disclose = str(source.disclose, EFFECT_TEXT_MAX);
        if (disclose) effect.disclose = disclose;
        const resolve = source.resolve as Record<string, unknown> | undefined;
        const resolveId = str(resolve?.id, 80);
        if (
          resolveId &&
          resolvable.has(resolveId) &&
          ["addressed", "forgiven", "festering"].includes(resolve?.status as string)
        ) {
          effect.resolve = { id: resolveId, status: resolve!.status as "addressed" | "forgiven" | "festering" };
        }
        if (Object.keys(effect).length > 1) effects.push(effect);
      }
      if (effects.length) (result[choice.id] ??= {})[optionId] = effects;
    }
  }
  return result;
}

/**
 * #2046: what each option of a side-with choice changes, set by the game: the one backed gains affection and trust;
 * each one passed over loses some affection (never below the level reached, S/state/relationship.ts) and the tension
 * between them rises. Trust is never lowered, as that is a hostile pick's (it would cost the hostile loss as well).
 */
export function sideWithEffects(side: NonNullable<Beat["sideWith"]>): Record<string, Effect[]> {
  const lis = Object.values(side.backs);
  return Object.fromEntries(
    Object.entries(side.backs).map(([option, backed]): [string, Effect[]] => [
      option,
      [
        { li: backed, trust: 1, affection: SIDE_WITH_AFFECTION.backed },
        ...lis
          .filter((li) => li !== backed)
          .map((li): Effect => ({ li, tension: 1, affection: -SIDE_WITH_AFFECTION.passedOver })),
      ],
    ]),
  );
}

// Writing a beat

interface Loaded {
  run: RunDocuments;
  chapter: Chapter;
}

async function load(deps: BeatDeps, runId: string, key: string): Promise<Loaded> {
  const [run, chapter] = await Promise.all([readRun(deps.store, runId), readChapter(deps.store, runId, key)]);
  if (!run) throw runNotFound();
  if (!chapter) throw notFound("chapter");
  return { run: { ...run, player: await withPersonaStoryAbout(deps.runtime, run.player) }, chapter };
}

const castUnits = (run: RunDocuments) =>
  Object.keys(run.state.lis).flatMap((li) => run.units.filter((unit) => unit.id === li));

/** The scenes waiting to be written or being written (#3093), each by its beat id, a Rewrite's with its version. */
const sceneWrites = new Map<string, Promise<Beat | null>>();

/**
 * Runs `work`, the write of `scene`, unless one is waiting or running already: its scene or its failure answers this
 * call too, so nothing is written behind a write that fails. A lookahead that found nothing to write (null) answers
 * nobody else: the first of those who waited for it writes, and the others wait again. A Cancel forgets the write at
 * once, so an ask right after it starts its own.
 */
async function writeOnce<T extends Beat | null>(
  scene: string,
  signal: AbortSignal | undefined,
  work: () => Promise<T>,
): Promise<Beat | T> {
  const running = sceneWrites.get(scene);
  const written = running && (await running);
  if (written) return written;
  if (sceneWrites.has(scene)) return writeOnce(scene, signal, work);
  const write = work();
  const forget = () => {
    signal?.removeEventListener("abort", forget);
    if (sceneWrites.get(scene) === write) sceneWrites.delete(scene);
  };
  sceneWrites.set(scene, write);
  signal?.addEventListener("abort", forget, { once: true });
  write.then(forget, forget);
  return write;
}

/** How many failed asks are kept: enough for every open page, and a page only sends its own last ask again. */
const FAILED_ASKS_MAX = 100;

/**
 * The asks whose write failed (#3093), oldest first, by story and the id the reader sends with every send of one ask.
 * In memory only: a restart forgets them, so an ask sent again after it writes the scene.
 */
const failedAsks = new Map<string, { error: unknown }>();

/** Runs `write` for `ask`. The same ask sent again after it failed (the page was away) gets that failure instead. */
async function keepFailure<T>(runId: string, ask: string | undefined, write: () => Promise<T>): Promise<T> {
  const key = ask && `${runId}/${ask}`;
  const failed = key && failedAsks.get(key);
  if (failed) throw failed.error;
  try {
    return await write();
  } catch (error) {
    if (key) failedAsks.set(key, { error });
    if (failedAsks.size > FAILED_ASKS_MAX) failedAsks.delete(failedAsks.keys().next().value!);
    throw error;
  }
}

/** Runs `operation` in the run's Cancel scope; a Cancel while it runs is a 409. */
export async function cancellable<T>(
  deps: BeatDeps,
  runId: string,
  operation: (signal?: AbortSignal) => Promise<T>,
): Promise<T> {
  if (!deps.cancellation) return operation();
  const result = await deps.cancellation.run(runId, (signal) => operation(signal));
  if (result && typeof result === "object" && (result as { ok?: unknown }).ok === false) {
    throw conflict("The story was cancelled.");
  }
  return result as T;
}

/**
 * #2939: `cancellable` for a plan whose last write saves what it made and checks Cancel first (a date, a hangout): a
 * Cancel answers once the plan stops, with what that write saved, or the 409 when it stopped before it.
 */
export async function cancellableSave<T>(
  deps: BeatDeps,
  runId: string,
  operation: (signal?: AbortSignal) => Promise<T>,
): Promise<T> {
  let running: Promise<T> | undefined;
  return cancellable(deps, runId, (signal) => (running = operation(signal))).catch((error: unknown) => {
    if (!running) throw error;
    return running.catch(() => {
      throw error;
    });
  });
}

const REWRITE_STALE = "This scene changed while it was being rewritten.";

/** True once the beat holds a first-play pick: a choice, or a stance of its Confrontation. */
const hasCanon = (beat: Beat) => Object.keys(beat.choiceCanon).length > 0 || !!beat.confrontation?.picks.length;

/**
 * True when the beat's Ease off cut its canon. A Confrontation eased off after its ending keeps its canon whole
 * (canon.ts confrontationCanon), so what was written after it still follows it.
 */
const cutShort = (beat: Beat) => !!beat.easedOff && !beat.confrontation?.ending;

const sameJson = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);

/** Every line the beat holds: its mainline, then each option's branch. */
const linesOf = (beat: Beat) => [
  ...beat.segments,
  ...beat.choices.flatMap((choice) => choice.options.flatMap((option) => option.segments)),
];

/** #2924: how many changes the player saved to the beat's lines (Edit lines); a lookahead follows only one count. */
const editsOf = (beat: Beat) => linesOf(beat).reduce((sum, segment) => sum + (segment.edited ?? 0), 0);

/** True while the stored beat is still the one a rewrite was checked against: no pick, read or Ease off since. */
const untouched = (stored: Beat, checked: Beat) =>
  stored.written.at === checked.written.at &&
  sameJson(stored.easedOff, checked.easedOff) &&
  sameJson(stored.choiceCanon, checked.choiceCanon) &&
  (stored.confrontation?.picks.length ?? 0) === (checked.confrontation?.picks.length ?? 0) &&
  (stored.undo?.length ?? 0) === (checked.undo?.length ?? 0) &&
  stored.readThrough === checked.readThrough;

/** What the player is told when a Rewrite is refused (S/story/rewrite-undo.ts rewriteBlock). */
const REWRITE_REFUSED: Record<RewriteBlock | "later", string> = {
  later: "Only the scene being read, or the one you just finished, can be rewritten.",
  "eased-off": "A scene you eased off can't be rewritten.",
  stance: "A Confrontation can't be rewritten once a stance is played.",
  unrecorded: "This scene was played before Rewrite could take its choices back, so it can't be rewritten.",
  chapter: "Reading this scene finished the chapter, so it can't be rewritten.",
  stage: "Reading this scene to its end moved the story on, so it can't be rewritten.",
  repair: "Reading this scene to its end moved the story on, so it can't be rewritten.",
  "his-side": "Reading this scene to its end moved the story on, so it can't be rewritten.",
  clearing: "Reading this scene to its end moved the story on, so it can't be rewritten.",
};

/** Check before paying for a rewrite and again when saving it. The next scene may have opened in another tab. */
async function checkLookahead(deps: BeatDeps, runId: string, key: string, i: number): Promise<void> {
  const following = await readBeat(deps.store, runId, key, i + 1);
  if (following && (following.shown || hasCanon(following) || following.readThrough > 0 || following.easedOff)) {
    throw conflict(REWRITE_REFUSED.later);
  }
}

/**
 * Takes back what the replaced scene's picks and read changed, newest first, while the chapter is still read as
 * far as when the rewrite was checked. Returns the changes taken back, newest first.
 */
async function revertScene(
  deps: BeatDeps,
  runId: string,
  key: string,
  replacing: Beat,
  readAtCheck: number | undefined,
): Promise<StateUndo[]> {
  const undone = [...(replacing.undo ?? [])].reverse();
  const state = await deps.store.updateDoc(runDocTarget("state", stateId(runId)), normalizeState, (current) => {
    const progress = current.chapters[key];
    if (progress?.completed || (readAtCheck !== undefined && (progress?.beatsRead ?? 0) !== readAtCheck)) {
      throw conflict(REWRITE_STALE);
    }
    return undone.reduce(revertUndo, current);
  });
  if (!state) throw runNotFound();
  return undone;
}

/** Puts back what revertScene took back, oldest first, when the scene turned out to have changed. */
async function redoScene(deps: BeatDeps, runId: string, undone: StateUndo[]): Promise<void> {
  try {
    await deps.store.updateDoc(runDocTarget("state", stateId(runId)), normalizeState, (current) =>
      [...undone].reverse().reduce(redoUndo, current),
    );
  } catch (error) {
    deps.runtime.logger.error(error, "[otome-forge] A stale rewrite could not put back what its scene did");
  }
}

/**
 * #2458: her friends in a chapter (S/story/friends.ts friendCards), as its first scene told them: their ids and ranks
 * are saved on the chapter then, and every later scene sends those, so the HER FRIENDS block in the cached story
 * context never changes mid-chapter (a rank reached or a friend joining in between waits for the next chapter).
 */
async function chapterFriends(
  deps: BeatDeps,
  runId: string,
  chapter: Chapter,
  run: RunDocuments,
): Promise<FriendCard[] | undefined> {
  const cardsOf = (saved: NonNullable<Chapter["friends"]>) => {
    const cards = saved.flatMap(({ id, level }) => {
      const unit = run.friends?.find((entry) => entry.id === id && entry.friend);
      return unit ? [{ unit, level }] : [];
    });
    return cards.length ? cards : undefined;
  };
  if (chapter.friends) return cardsOf(chapter.friends);
  const chosen = (friendCards(run, chapter.kind, !!chapter.friendStory || !!chapter.ending) ?? []).map((card) => ({
    id: card.unit.id,
    level: card.level,
  }));
  const saved = await deps.store.updateDoc(
    runDocTarget("chapter", chapterId(runId, chapter.key)),
    normalizeChapter,
    (current) => (!current || current.friends ? current : { ...current, friends: chosen }),
  );
  return cardsOf(saved?.friends ?? chosen);
}

/**
 * Writes beat `i` of the chapter from its node and the canon before it, and saves it. A rewrite (`replacing`, the beat
 * it was checked against) replaces it only while that beat is untouched and still the one being read.
 */
async function generateBeat(
  deps: BeatDeps,
  runId: string,
  key: string,
  i: number,
  {
    debugMode,
    review,
    signal,
    replacing,
    readAtCheck,
  }: PaintMode & {
    signal?: AbortSignal;
    replacing?: Beat;
    /** The chapter's beats read when the rewrite was checked; a read since makes it stale. */
    readAtCheck?: number;
  },
): Promise<Beat> {
  signal?.throwIfAborted();
  let { run, chapter } = await load(deps, runId, key);
  // #3222: an older NSFW story's bibles gain how each of them is when intimate before the scene reads them.
  if (await fillWhenIntimate(deps, runId, run, key, { debugMode, signal })) {
    ({ run, chapter } = await load(deps, runId, key));
  }
  const node = chapter.nodes[i];
  if (!node) throw notFound("beat");
  // The beat this one follows, as it was written from: a rewrite, an Ease off or (#2924) an edit of its lines while
  // this one is written makes this one stale, and it is not saved. Read before the story so far, so a cut that lands
  // between the two reads shows as a change.
  const basis = i > 0 ? await readBeat(deps.store, runId, key, i - 1) : null;
  const sameBasis = (current: Beat | null) =>
    !basis ||
    (!!current &&
      current.written.at === basis.written.at &&
      cutShort(current) === cutShort(basis) &&
      editsOf(current) === editsOf(basis));
  const storySoFar = await chapterScenes(deps.store, runId, key, i, run.player.name);
  if (storySoFar === null) throw conflict("An earlier beat of this chapter is not settled yet.");
  const units = castUnits(run);
  const present = units.filter((unit) => node.cast.includes(unit.id));
  // #2155: his side tells one scene again, from his point of view, with only what he may know.
  const pov = chapter.hisSide && chapter.li ? chapter.li : undefined;
  const told = chapter.hisSide && pov ? await hisSideSource(deps.store, runId, chapter.hisSide, run.player.name) : null;
  if (chapter.hisSide && !told) throw conflict("The scene this side tells again cannot be read.");
  // The previous chapter in full is the one this chapter's storyline continues: the main story's for a main chapter,
  // his own for his route or repair chapter; a date or a story takes the newest the scene may know. The story context
  // is what every scene of the chapter may know (and a main chapter's plan, #2091): his own canon too in his own
  // chapter, where he is in every node. What only some may know follows who is in this one, with the recalls. A
  // storyline's chapter (main, route, repair) is also given the last Character Story, whoever is in the scene (#2126),
  // as its plan is; a date's or a story's scenes are not.
  // A side chapter tells a scene of a chapter before it again, so the story's memory, which is the story as it is now,
  // would hand it chapters that came after the moment it retells: it gets the scene itself (hisSideSource) and none.
  // The chapter's small memories are everyone's in it, chosen by its first scene (see the header).
  // #2458: a friend's own story (or a hangout) is theirs: they are in every scene of it, as a love interest is in his.
  const friendly = chapter.friendStory?.friends ?? [];
  const everyone = [...new Set([...chapter.nodes.flatMap((entry) => entry.cast), ...friendly])];
  // #2614: the chapter's saved lists are fitted to the run's memory size by the scene that saves its context, in place
  // of one not current at that size (read at a larger size, or while the upkeep owed the timeline) or, #2615, of none:
  // a plan saves the earlier chapters it chose with no context (but a main chapter's), at a size that may have been
  // lowered since.
  const fit = !currentContext(chapter.context, run.world.memoryTokens ?? MEMORY_TOKENS_DEFAULT);
  // #2615, #2643: a character's own `story-*` chapter (Memory Character Story, bond story, Moment, first-wear, home,
  // birthday, figurine, clear-the-air, or a friend's rank/make-up/clear-air story) continues his own character chapters
  // (`continues: { story: ownStoryOwner }`), and one with no plan call chooses its recalled chapters in its first scene.
  const ownStoryOwner =
    chapter.kind === "story" && !chapter.hisSide && !chapter.prestige && !chapter.ending
      ? chapter.friendStory
        ? chapter.friendStory.kind === "hangout"
          ? undefined
          : chapter.friendStory.friends[0]
        : (chapter.li ?? chapter.lead) || undefined
      : undefined;
  const continues =
    chapter.kind === "main"
      ? ("main" as const)
      : (chapter.kind === "route" || chapter.kind === "repair") && chapter.li
        ? chapter.li
        : ownStoryOwner
          ? { story: ownStoryOwner }
          : undefined;
  const choosing = !chapter.recalled && !chapter.context && !chapter.connectionId && !!ownStoryOwner;
  const recall = (memories: readonly string[] | undefined): Promise<StoryContext> =>
    recallText(deps, runId, {
      job: "narration",
      // #2710: everyone in the chapter, as its small memories are, so its recalls are the same for each of its scenes
      // and go in its cached part (S/prompts.ts beatMessages).
      cast: everyone,
      sceneCast: [...node.cast, ...friendly],
      scenePlace: node.place,
      ...(pov ? { reader: pov } : {}),
      // #2459: the epilogue is everyone's, as a main chapter is.
      cached: chapter.kind === "main" || chapter.ending ? {} : { li: friendly[0] ?? chapter.li ?? chapter.lead },
      ...(continues ? { continues } : {}),
      lastStory:
        chapter.kind === "main" ||
        chapter.kind === "route" ||
        chapter.kind === "repair" ||
        (!!ownStoryOwner && !chapter.friendStory),
      // Long-term recall: exactly the earlier chapters its plan chose, in their order (S/story/canon.ts), its Lead's
      // route and repair chapters among them (#2304).
      ...(chapter.recalled ? { recalled: chapter.recalled, recallPieces: chapter.recallPieces } : {}),
      ...(chapter.friendStory?.kind === "hangout" ? { friends: friendly } : {}),
      ...(choosing ? { chooseBy: [chapter.title, node.guide], places: chapter.nodes.map((entry) => entry.place) } : {}),
      ...(isSoloMain(chapter)
        ? { recallLed: null }
        : chapter.kind === "main" && chapter.recalled
          ? { recallLed: chapter.lead }
          : {}),
      pool: { cast: everyone, ...(memories ? { ids: memories } : {}) },
      ...(fit ? { fit: true } : {}),
      query: {
        cues: [storySoFar.join("\n\n").slice(-2000), node.guide].filter(Boolean),
        plan: node.guide,
        speakers: [
          run.player.name,
          ...present.map((unit) => unit.name),
          ...(run.friends ?? []).filter((unit) => friendly.includes(unit.id)).map((unit) => unit.name),
        ].filter(Boolean),
      },
      signal,
      debugMode,
    });
  let memory: StoryContext = told
    ? { text: "", overview: "", details: [], maxContext: null, prefix: "", fate: "", optional: [] }
    : await recall(chapter.memories);
  if (!told && !chapter.memories && memory.memories) {
    const chosen = memory.memories;
    const saved = await deps.store.updateDoc(
      runDocTarget("chapter", chapterId(runId, key)),
      normalizeChapter,
      (current) => (!current || current.memories ? current : { ...current, memories: chosen }),
    );
    // Another scene of the chapter chose first: send what it saved, so every scene's stays the same.
    const kept = saved?.memories;
    if (kept && kept.join("\n") !== chosen.join("\n")) memory = await recall(kept);
  }
  // #2615: the earlier chapters it chose (above), saved as a plan saves them; the first save wins, as the context's
  // below does, so every scene sends the context that holds them.
  if (choosing && memory.recalled) {
    const chosen = memory.recalled;
    const recallPieces = memory.recallPieces;
    await deps.store.updateDoc(runDocTarget("chapter", chapterId(runId, key)), normalizeChapter, (current) =>
      !current || current.recalled ? current : { ...current, recalled: chosen, recallPieces },
    );
  }
  // What the chapter was planned with is what each of its scenes gets. recallText reads
  // the story as it is NOW, so background upkeep finishing mid-chapter (a summary saved, the timeline folded, his side
  // read) would hand the later scenes a different context from the earlier ones' — the same chapter, told two ways,
  // and a cache that misses every time the text moves. The context is saved on the chapter by its plan (a main one)
  // or its first scene, and every scene sends it, as `recalled` and the pool ids already are: rebuilt from its parts,
  // so a scene that must shed some of it sheds the chapter's, never the story as it is now (frozenContext).
  // One exception, once: a context read from an earlier timeline form (or saved while its rebuild ran) is
  // replaced by the first scene that reads the rebuilt timeline whole (StoryContext `settled`), so a chapter in progress
  // learns what the earlier timeline had lost. Until then it keeps its own; after, the new one is kept as before.
  // #2614: so is a context read at a larger memory size than the run's now (a size
  // lowered in Settings; one saved before counts as the default's), by the first scene that reads the timeline once
  // the upkeep owes it nothing at the new size (`settled`, S/memory/timeline.ts owedAt). That scene's small memories
  // and recalled chapters are the chapter's saved ones fitted to the new size (recallText `fit`), saved with the new
  // context, so every later scene sends the same: one cache miss for each lowering, and nothing changes at an
  // unchanged or raised size. #2615: a chapter whose plan saved the earlier chapters it chose and no context (all but a
  // main chapter's) has them fitted the same way by the scene that saves its first settled context, so a size lowered
  // between its plan and that scene reaches them too.
  if (!told) {
    const live = memory;
    const keeps = (context: ChapterContext | undefined) =>
      !!context && (currentContext(context, live.memoryTokens) || !live.settled);
    const saved =
      (keeps(chapter.context) ? chapter.context : undefined) ??
      (live.text
        ? // Another scene wrote first: the first save wins, so every scene sends that one.
          ((
            await deps.store.updateDoc(runDocTarget("chapter", chapterId(runId, key)), normalizeChapter, (current) =>
              !current || keeps(current.context)
                ? current
                : {
                    ...current,
                    context: chapterContextOf(live),
                    // #2614: the lists it was read with, fitted to the size (`fit`). A pool that could not be read
                    // fits nothing, so its ids go and the next scene chooses again at the new size, as a first
                    // scene's does (S/story/canon.ts).
                    ...(fit
                      ? { recalled: live.recalled, recallPieces: live.recallPieces, memories: live.memories }
                      : {}),
                  },
            )
          )?.context ?? chapter.context)
        : chapter.context);
    // ponytail: the chapter keeps its context even when a later, longer scene cannot fit what of it cannot give way
    // (the summaries that always stay, the previous chapter's first and last scenes); that scene answers `capacity`
    // until the connection is larger or (#2614) the memory size is lowered, from the next scene after the upkeep, where
    // before upkeep folding the backlog could have rescued it. Ceiling: a chapter opened on a connection already at its
    // limit. Upgrade path: on `capacity`, retry once with `live`.
    if (saved) memory = frozenContext(saved, live);
  }
  const fitted = fitChapterMemory(memory, storySoFar, run.world.memoryTokens ?? MEMORY_TOKENS_DEFAULT);
  memory = fitted.memory;
  // #2509: what everyone wears in this node, from the chapter's wardrobe (picked and saved by its first scene, S/story/
  // scene-looks.ts): the scene writer sees them dressed in it, and the looks they may change into, each described.
  const picking = !chapter.wardrobe;
  const wardrobe = await chapterWardrobe(deps, runId, chapter, run, {
    ...(memory.previous ? { previous: memory.previous } : {}),
    underway: i > 0 || !!replacing,
  });
  const looksNow = (i > 0 && (await beatLooks(deps.store, runId, { key, wardrobe }, i - 1))) || wardrobe.start;
  const outfitted = withOutfits(run, picking ? await readRun(deps.store, runId) : null);
  const dressedRun = dressRun(outfitted, looksNow);
  const wearersIn = (dressed: typeof dressedRun, lis: readonly Unit[]) =>
    [
      { who: ME, name: run.player.name || "the protagonist", person: dressed.player },
      ...lis.map((unit) => ({
        who: unit.id,
        name: unit.name,
        person: dressed.units.find((entry) => entry.id === unit.id) ?? unit,
      })),
    ].map((wearer) => ({ ...wearer, looks: offeredLooks(wardrobe, wearer.who, wearer.person) }));
  const wearers = wearersIn(dressedRun, present);
  const changing = wearers.filter((wearer) => wearer.looks.length > 1);
  const lookName = (own: ReadonlyArray<{ id: string; name: string }>, who: string, worn: typeof looksNow) =>
    own.find((look) => look.id === lookOf(worn, who))?.name ?? EVERYDAY;
  // #2710: the chapter's cast is dressed as the chapter opens (its first scene writes it once, below); a node names only
  // who in it wears another look since.
  const startRun = dressRun(outfitted, wardrobe.start);
  // His side tells a scene again as it was: nobody changes in it.
  const looks: SceneLooks | undefined = pov
    ? undefined
    : {
        change: anyChange(wardrobe),
        people: wearersIn(
          startRun,
          units.filter((unit) => everyone.includes(unit.id)),
        )
          .filter((wearer) => wearer.looks.length > 1)
          .map(({ who, name, looks: own }) => ({
            name,
            now: lookName(own, who, wardrobe.start),
            can: own.map(({ name: look, outfit }) => ({ name: look, outfit })),
            underwear: own.find((look) => look.id === costumeItemId("underwear", who))?.name,
            alternateForm: who === ME ? undefined : own.find((look) => look.id === altFormItemId(who))?.name,
          })),
        // A date's love interests choose what they wear for it, in its first scene.
        ...(chapter.kind === "date"
          ? { choosing: changing.filter(({ who }) => who !== ME).map(({ name }) => name) }
          : {}),
        moved: changing
          .filter(({ who }) => lookOf(looksNow, who) !== lookOf(wardrobe.start, who))
          .map(({ who, name, looks: own }) => ({ name, now: lookName(own, who, looksNow) })),
      };
  const state = pov && chapter.hisSide ? stateAtMoment(run.state, pov, chapter.hisSide) : run.state;
  // #2710: every love interest's card and what everyone wears are picked once per
  // chapter: its first scene writes them and the chapter keeps them (the first save wins), so each of its scenes sends
  // the same text in its cached part. The notebooks are the player's to edit or delete (a delete is final), so a
  // change to them since writes the cards again, from the chapter's opening looks and the state now. So does a change to
  // how one of them is when intimate (#3222): a chapter begun before it was written has cards that do not say it.
  const notebooks = fingerprintOf(
    [
      chapterNotebooks({ units: castUnits(startRun), state, chapter }),
      ...(intimacyOpen(run.world.content)
        ? castUnits(startRun).flatMap((unit) => unit.bible?.intimacy?.whenIntimate || [])
        : []),
    ].join("\n"),
  );
  let cards = chapter.cardsNotebooks === notebooks ? chapter.cards : undefined;
  if (cards === undefined) {
    const written = chapterCastText({
      world: run.world,
      player: startRun.player,
      units: castUnits(startRun),
      state,
      chapter,
      ...(looks ? { looks } : {}),
    });
    const saved = await deps.store.updateDoc(
      runDocTarget("chapter", chapterId(runId, key)),
      normalizeChapter,
      (current) =>
        !current || (current.cards !== undefined && current.cardsNotebooks === notebooks)
          ? current
          : { ...current, cards: written, cardsNotebooks: notebooks },
    );
    cards = saved?.cards ?? written;
  }
  const last = i === chapter.nodes.length - 1;
  const mustChoose =
    chapter.kind === "route" && !!node.gate && !!chapter.stage && stageRow(chapter.stage).gate === "confrontation";
  // #3150: a child friend's own story has no Heat (S/prompts.ts beatMessages), so no explicit key image or haptics.
  const sceneWorld = childrenOfStory(chapter, run.friends).length ? childWorld(run.world) : run.world;
  const cgOpen = nodeCgOpen(sceneWorld, node);
  const cgExplicit = explicitMarkAllowed(sceneWorld, node.animated);
  const side = sideWithCast(chapter, node, units);
  const context: BeatContext = {
    node,
    savedPlaces: run.world.places,
    units,
    state: run.state,
    last,
    mustChoose,
    ...(last && node.riddle ? { riddle: true } : {}),
    cgOpen,
    cgExplicit,
    ...(hapticsOn(sceneWorld) ? { haptics: true } : {}),
    children: childNames(run.friends),
    ...(run.world.audio.emotionCues && run.world.audio.tts ? { cues: true } : {}),
    ...(run.world.audio.soundCues ? { sounds: true } : {}),
    ...(chapter.kind === "date" ? { date: { goesWrong: chapter.date?.goesWrong ?? false } } : {}),
    ...(side ? { sideWith: side } : {}),
    ...(pov ? { pov } : {}),
  };
  const opponent = confrontationOpponent(chapter, node, units);
  // Chapter 1 opens where the prologue ended, with the choices taken in it.
  const prologueCanon =
    key === mainChapterKey(1) && i === 0
      ? ((await chapterSoFar(deps.store, runId, PROLOGUE_KEY, 1, run.player.name)) ?? "").trim()
      : "";
  const prologue = prologueCanon
    ? prologueEnding(await readBeat(deps.store, runId, PROLOGUE_KEY, 0), prologueCanon)
    : "";
  // In a small window the prologue starts later: this scene goes on from its end.
  const trimmable = [{ text: prologueCanon, keep: "end" as const }];
  const input = {
    world: run.world,
    player: dressedRun.player,
    units: castUnits(dressedRun),
    ...(looks ? { looks } : {}),
    state,
    chapter,
    node,
    storySoFar: fitted.storySoFar,
    cast: cards,
    memory: memory.text,
    recalls: memory.recalls?.text ?? "",
    evidence: memory.evidence?.text,
    pool: memory.pool?.text ?? "",
    // The arc's line for a main chapter goes in the story context, as P5 sends it (#2066).
    arc:
      chapter.kind === "main" && chapter.number
        ? (arcCovering(await listArcs(deps.store, runId), chapter.number) ?? null)
        : null,
    prologue,
    // A main chapter's first scene picks up from the last Character Story, as its plan does (S/story/canon.ts).
    handOff: memory.handOff ?? "",
    ...(told ? { hisSide: told.text } : {}),
    ...(hapticsOn(sceneWorld) ? { toys: deps.haptics?.devicesText() ?? "" } : {}),
    // #2458: her friends, in the chapters they come into, as its first scene told them (chapterFriends).
    friends: pov ? undefined : await chapterFriends(deps, runId, chapter, run),
    // #3150: his side, a date and any other chapter without that block still say who is a child.
    children: (run.friends ?? []).filter((unit) => childTag(unit)),
  };
  let body: Omit<Beat, "key" | "i" | "kind" | "choiceCanon" | "applied" | "readThrough" | "written" | "rewrites">;
  let written: { connectionId: string; model: string };
  // #3169: a limit or a choice of the player's changed the scene from what its arc planned, or still decides it, so its
  // film shows the scene as it was written, not the plan they may have declined.
  let offPlan = false;
  // #2728: while the hand-off is on, a node its plan marked as reaching sex is written by the sex scene connection
  // (Settings → Connections); every other node, and every node while it is off, by the Story connection.
  const job = node.sex && sexHandoff(run.world) ? "sex" : "narration";
  if (opponent) {
    // P12 (a Closer's P12c): the whole game in one call; its opening is the beat's segments.
    const climax = node.kind === "closer" ? "closer" : "confrontation";
    const lists = segmentLists(context);
    const intimateRoom = run.world.content.heat === "explicit";
    const shape = { li: opponent, node, cgOpen, cgExplicit, climax, intimateRoom } as const;
    type Game = Exclude<ReturnType<typeof normalizeConfrontationReply>, string>;
    // #3150: its lines, and the label and words of each move it offers.
    const childProblemOf = (game: Game) => {
      const options = game.confrontation.rounds.flatMap((round) => Object.values(round.options));
      const offered = options.flatMap((option) => [option.label, option.selection.text]);
      return childSceneProblem(context, confrontationLines(game), game.cg, offered);
    };
    const { value, connectionId, model } = await generateJson(deps, {
      runId,
      job,
      label: `${climax}/${key}/${i}`,
      messages: (climax === "closer" ? closerMessages : confrontationMessages)({ ...input, li: opponent }),
      memory,
      schema: ConfrontationReplySchema,
      normalize: (reply) => {
        const game = normalizeConfrontationReply(reply, shape, lists);
        return typeof game === "string" ? game : childProblemOf(game) || reply;
      },
      trimmable,
      maxTokens: 7000,
      debugMode,
      lane: "foreground",
      signal,
    });
    signal?.throwIfAborted();
    const game = normalizeConfrontationReply(value, shape, lists) as Game;
    childProblemOf(game);
    body = {
      places: game.places,
      segments: game.segments,
      choices: [],
      effects: {},
      musicMood: game.musicMood,
      ...(game.cg ? { cg: game.cg } : {}),
      confrontation: game.confrontation,
    };
    written = { connectionId, model };
  } else {
    if (!pov && explicitBeat(run.world, node)) context.explicitSources = sceneBoundaries(input);
    const { value, connectionId, model } = await generateJson(deps, {
      runId,
      job,
      label: `beat/${key}/${i}`,
      messages: beatMessages(input),
      memory,
      schema: BeatReplySchema,
      // Only the writer's private explanation can be a refusal. A real player decision still counts.
      isRefusal: ({ limited }) =>
        !!context.explicitSources &&
        typeof limited === "string" &&
        writerDeclined(limited) &&
        !matchesSceneBoundary(limited, context.explicitSources),
      normalize: (reply) => {
        const beat = normalizeBeatReply(reply, context);
        if (typeof beat === "string") return beat;
        return (chapter.kind === "prologue" && prologueProblem(beat, units)) || reply;
      },
      trimmable,
      maxTokens: 6000,
      debugMode,
      lane: "foreground",
      signal,
    });
    signal?.throwIfAborted();
    const scene = normalizeBeatReply(value, context) as NormalizedBeat;
    offPlan = !!context.explicitSources && (hasEvidence(value.limited) || !!scene.sexAt?.some((mark) => mark.branch));
    body = {
      places: scene.places,
      segments: scene.segments,
      choices: scene.choices,
      // #2025: an extra story is imagined, never canon: its picks move nothing between them (no trust, tension,
      // grievance, disclosure or affection loss). #2046: a side-with choice's effects are the game's, replacing any the
      // reply gave it.
      effects: chapter.prestige
        ? {}
        : {
            ...effectsOf(value, scene.choices, context),
            ...(scene.sideWith ? { [scene.sideWith.choice]: sideWithEffects(scene.sideWith) } : {}),
          },
      ...(context.date ? { scores: scoresOf(value, scene.choices) } : {}),
      ...(scene.sideWith ? { sideWith: scene.sideWith } : {}),
      ...(scene.riddle ? { riddle: scene.riddle } : {}),
      ...(() => {
        const wear = looks ? wearOf(value.wear, wearers, looksNow) : undefined;
        return wear ? { wear } : {};
      })(),
      musicMood: scene.musicMood,
      ...(scene.cg ? { cg: scene.cg } : {}),
      ...(scene.sexAt ? { sexAt: scene.sexAt } : {}),
    };
    written = { connectionId, model };
  }
  const beat: Beat = {
    key,
    i,
    kind: node.kind,
    ...body,
    choiceCanon: {},
    applied: {},
    readThrough: 0,
    written: { at: new Date().toISOString(), ...written },
    rewrites: replacing ? replacing.rewrites + 1 : 0,
  };
  // #3169: an animated scene written without its key image still gets one, or its film would be lost.
  if (node.animated && videosOn(sceneWorld)) {
    const cg = beat.cg ?? lateKeyImage({ ...run, world: sceneWorld }, chapter, beat);
    beat.cg = { ...cg, ...(offPlan ? { offPlan } : {}) };
  }
  const basisChanged = () => conflict("The scene before this one changed while it was being written.");
  if (!sameBasis(await readBeat(deps.store, runId, key, i - 1))) throw basisChanged();
  if (replacing) {
    // A pick, a read to the end or an Ease off may land while the rewrite is written (a reader reopened meanwhile, or
    // another tab): the beat the player read stays canon. The state shows a finished read; the stored beat, below,
    // shows the rest, and a finish still on its way by the readThrough its read wrote first.
    const progress = (await deps.store.readDoc(stateId(runId), normalizeState))?.chapters[key];
    const read = progress?.beatsRead ?? 0;
    if (progress?.completed || (readAtCheck === undefined ? read > i : read !== readAtCheck)) {
      throw conflict(REWRITE_STALE);
    }
  }
  const save = async () => {
    if (replacing) {
      await checkLookahead(deps, runId, key, i);
      const current = await readBeat(deps.store, runId, key, i);
      if (!current || !untouched(current, replacing)) throw conflict(REWRITE_STALE);
    }
    signal?.throwIfAborted();
    const target = runDocTarget("beat", beatId(runId, key, i));
    // Keep the CG as it was when replaced. It may have been painted during generation.
    let replaced = null as Beat | null;
    // The replaced scene's picks and read are taken back first. If the process stops between the two writes, the
    // old scene's picks have no applied entry, so they land again the next time it is read (chooseOption, finishBeat).
    const undone = replacing?.undo?.length ? await revertScene(deps, runId, key, replacing, readAtCheck) : [];
    let saved: Beat | null;
    try {
      // #3083: the scene written ahead from the replaced one goes before the new version is saved. Whoever finds that
      // version (a Rewrite sent again) finds nothing left of the old one, even when this stopped halfway.
      // ponytail: a pick that lands since the check above still refuses the rewrite, and the scene ahead is written
      // again (1 call). Upgrade path: replace the one and remove the other in a single write.
      if (replacing) await dropBeatsAfter(deps, runId, chapter, i);
      saved = await deps.store.mutateDoc(target, normalizeBeat, (stored) => {
        if (!replacing) return stored ?? beat;
        if (!stored || !untouched(stored, replacing)) throw conflict(REWRITE_STALE);
        replaced = stored;
        return beat;
      });
    } catch (error) {
      // The old scene changed meanwhile and stays: what it did comes back.
      if (undone.length) await redoScene(deps, runId, undone);
      throw error;
    }
    if (saved?.written.at !== beat.written.at) return saved ?? beat;
    // Ease off may have cut the preceding scene between the check above and this save.
    if (!sameBasis(await readBeat(deps.store, runId, key, i - 1))) {
      await deps.store.removeDoc(beatId(runId, key, i));
      throw basisChanged();
    }
    if (replaced) releaseArt(deps, runId, replaced);
    paintScene(deps, runId, saved, { debugMode, review });
    return saved;
  };
  // Serialize just the save with opening the lookahead. The model call must never hold up a stored scene.
  return replacing ? runForeground(beatId(runId, key, i + 1), save) : save();
}

const artFailed = (deps: BeatDeps, beat: Pick<Beat, "key" | "i">, what: string) => (error: unknown) =>
  deps.runtime.logger.warn(
    "[otome-forge] Art for %s/%d (%s) not queued: %s",
    beat.key,
    beat.i,
    what,
    error instanceof Error ? error.message : String(error),
  );

/** Runs one art call in the background: a throw or a rejection is logged, and the story goes on. */
function inBackground(deps: BeatDeps, beat: Pick<Beat, "key" | "i">, what: string, call: () => unknown): void {
  try {
    void Promise.resolve(call()).catch(artFailed(deps, beat, what));
  } catch (error) {
    artFailed(deps, beat, what)(error);
  }
}

/**
 * A written beat's places and CG (S/art/cg.ts queueScenePaints): painted now, or left waiting for the tap. The scene
 * the lookahead writes ahead is painted too, so its CG is ready by the time the reader reaches it. An Ease off or a
 * Rewrite that drops it lets its CG go: a paint still waiting in the lane stops, and one
 * already painted is deleted again, so only that one was paid for.
 */
function paintScene(deps: BeatDeps, runId: string, beat: Beat, mode: PaintMode): void {
  const art = deps.art;
  if (art) inBackground(deps, beat, "scene", () => art.queueScenePaints(runId, beat, mode));
}

/**
 * The CG of a beat being read, as it is served: a written beat's paint has usually written its record already; one
 * that has none yet (it is still starting, or this process restarted since) gets it now. Only its record is awaited,
 * so the reader's first art read sees it pending or waiting; the paid paint goes on in the background. Resolves the
 * beat with that record. A CG with a record is left as it is.
 */
async function prepareCg(deps: BeatDeps, runId: string, beat: Beat, mode: PaintMode): Promise<Beat> {
  const art = deps.art;
  if (!art?.prepareSceneCg || !beat.cg || beat.cg.art) return beat;
  try {
    return await art.prepareSceneCg(runId, beat, mode);
  } catch (error) {
    artFailed(deps, beat, "cg")(error);
    return beat;
  }
}

/**
 * The faces of the love interests who speak in a beat served (a stance game's every line counts), for the look each of
 * them wears in it (#2509): a look a scene puts him in gets its faces as Wear at home's does.
 */
function queueFaces(deps: BeatDeps, runId: string, beat: Beat, debugMode: boolean): void {
  const art = deps.art;
  if (!art) return;
  const lines = beat.confrontation ? { segments: confrontationLines(beat), choices: [] } : beat;
  inBackground(deps, beat, "expressions", async () => {
    const chapter = await readChapter(deps.store, runId, beat.key);
    const looks = chapter && (await beatLooks(deps.store, runId, chapter, beat.i));
    const run = looks ? await readRun(deps.store, runId) : null;
    const bases = run
      ? Object.fromEntries(
          run.units.flatMap((unit) => {
            const url = wornLookUrl(dressed(unit, lookOf(looks!, unit.id)));
            return url ? [[unit.id, url]] : [];
          }),
        )
      : undefined;
    art.queueExpressions(runId, lines, { debugMode, ...(bases ? { bases } : {}) });
  });
}

/** A beat that is replaced or removed lets its CG's gallery image and film go (unless the album keeps them). */
function releaseArt(deps: BeatDeps, runId: string, beat: Beat): void {
  const art = deps.art;
  if (art && beat.cg?.art) inBackground(deps, beat, "release", () => art.releaseBeatArt(runId, beat));
}

/** Whether the player may have beat `i` written now: it is the one being read, or the next one (the lookahead). */
function writable(run: RunDocuments, chapter: Chapter, i: number): boolean {
  const progress = run.state.chapters[chapter.key];
  return i < chapter.nodes.length && !progress?.completed && i <= (progress?.beatsRead ?? 0) + 1;
}

/**
 * Queues the node after `beat` in the background of the run's queue, unless the beat ends on a big choice or is a
 * Confrontation that has not ended (the stance that ends it queues it).
 */
function queueLookahead(deps: BeatDeps, runId: string, chapter: Chapter, beat: Beat, mode: PaintMode): void {
  const next = beat.i + 1;
  if (next >= chapter.nodes.length || beat.choices.some((choice) => choice.kind === "big")) return;
  if (beat.confrontation && !beat.confrontation.ending) return;
  void (async () => {
    if (await readBeat(deps.store, runId, chapter.key, next)) return;
    await cancellable(deps, runId, (signal) =>
      writeOnce(beatId(runId, chapter.key, next), signal, () =>
        readOrGenerate<Beat | null>(
          runId,
          () => readBeat(deps.store, runId, chapter.key, next),
          async () => {
            // The beat it follows may have been rewritten or eased off while this waited in the queue.
            const current = await readBeat(deps.store, runId, chapter.key, beat.i);
            if (!current || current.written.at !== beat.written.at || cutShort(current)) return null;
            // A route chapter waits while a rupture stands (no beat of it opens), so nothing is paid for meanwhile.
            if (await routeLocked(deps, runId, chapter)) return null;
            if (unanswered(chapter)) return null;
            return generateBeat(deps, runId, chapter.key, next, { ...mode, signal });
          },
        ),
      ),
    );
  })().catch((error: unknown) => {
    deps.runtime.logger.warn(
      "[otome-forge] Lookahead for %s/%d stopped: %s",
      chapter.key,
      next,
      error instanceof Error ? error.message : String(error),
    );
  });
}

/** True while a rupture with the love interest of this route chapter stands (his route chapters stay locked). */
async function routeLocked(deps: BeatDeps, runId: string, chapter: Chapter, state?: RunState): Promise<boolean> {
  if (chapter.kind !== "route" || !chapter.li) return false;
  const current = state ?? (await deps.store.readDoc(stateId(runId), normalizeState));
  return !!current?.lis[chapter.li]?.rupture;
}

/**
 * True while a rupture keeps beat `i` (`beat`: as stored, or null) of his route chapter from the reader: it is served,
 * read or eased off only once it has been on screen (never one the lookahead wrote meanwhile), and his gate only when
 * the rupture opened in it (stages.ts gateShut). Nothing is taken back: a finished chapter and the beats already read
 * replay.
 */
async function ruptureHolds(
  deps: BeatDeps,
  runId: string,
  chapter: Chapter,
  state: RunState,
  i: number,
  beat: Beat | null,
): Promise<boolean> {
  const progress = state.chapters[chapter.key];
  if (progress?.completed || i < (progress?.beatsRead ?? 0)) return false;
  if (!(await routeLocked(deps, runId, chapter, state))) return false;
  return !beat?.shown || gateShut(state, chapter, i);
}

/**
 * Removes the chapter's beats after `i` that nobody has read (they followed a beat that changed). Each lets go of the CG
 * of the revision actually removed, so one painted just before the removal is not left in the gallery.
 */
async function dropBeatsAfter(deps: BeatDeps, runId: string, chapter: Chapter, i: number): Promise<void> {
  for (let next = i + 1; next < chapter.nodes.length; next += 1) {
    const dropped = await deps.store.takeDoc(beatId(runId, chapter.key, next), normalizeBeat);
    if (dropped) releaseArt(deps, runId, dropped);
  }
}

/**
 * POST .../beats/:i {rewrite?, rewrites?, ask?}: the stored beat, or a newly written one, then the lookahead. #3083: a
 * rewrite that names the version it replaces (`rewrites`) is answered by any other version, so a request sent again
 * after its first answer was lost gets the scene the first one wrote. #3093: or its failure, when it names its `ask`.
 */
export async function serveBeat(
  deps: BeatDeps,
  runId: string,
  key: string,
  i: number,
  {
    rewrite = false,
    rewrites,
    ask,
    debugMode,
    review,
  }: PaintMode & { rewrite?: boolean; rewrites?: number; ask?: string },
): Promise<Beat> {
  const { run, chapter } = await load(deps, runId, key);
  if (run.world.forge.phase !== "ready") throw conflict("The world is still being forged.");
  if (!chapter.nodes[i]) throw notFound("beat");
  // #2459: an ended story only replays what was written: no rewrite, no lookahead, no new art.
  const ended = !!run.state.ended;
  if (ended && rewrite) throw locked("This story has ended. It still opens to look at.");
  /** Whether a stored scene answers this request as it is. */
  const answers = (beat: Beat) => !rewrite || (rewrites !== undefined && beat.rewrites !== rewrites);
  const found = await readBeat(deps.store, runId, key, i);
  const stored = found && answers(found) ? found : null;
  if (await ruptureHolds(deps, runId, chapter, run.state, i, stored)) throw locked(ROUTE_LOCKED);
  const id = beatId(runId, key, i);
  let beat: Beat | null;
  if (rewrite && !stored) {
    const replace = (signal?: AbortSignal) =>
      runForeground(runId, async () => {
        // A Cancel while this waited in the queue: nothing is dropped and nothing is written.
        signal?.throwIfAborted();
        const [current, state] = await Promise.all([
          readBeat(deps.store, runId, key, i),
          deps.store.readDoc(stateId(runId), normalizeState),
        ]);
        const progress = state?.chapters[key];
        if (!current) throw notFound("beat");
        // The same request, waiting here behind its first ask, finds the scene that one wrote.
        if (answers(current)) return current;
        // The scene being read, or the one just read to its end, while its picks and read are on record to be
        // taken back (S/story/rewrite-undo.ts).
        const read = progress?.beatsRead ?? 0;
        const finished = read === i + 1;
        const block =
          rewriteBlock(current) ??
          (finished && !(current.undo ?? []).some((entry) => entry.kind === "finish") ? "unrecorded" : null);
        if (progress?.completed || read > i + 1) throw conflict(REWRITE_REFUSED.later);
        if (block) throw conflict(REWRITE_REFUSED[block]);
        await checkLookahead(deps, runId, key, i);
        return generateBeat(deps, runId, key, i, { debugMode, review, signal, replacing: current, readAtCheck: read });
      });
    // A rewrite that names no version rewrites each time.
    beat = await keepFailure(runId, ask, () =>
      cancellable(deps, runId, (signal) =>
        rewrites === undefined ? replace(signal) : writeOnce(`${id}@${rewrites}`, signal, () => replace(signal)),
      ),
    );
  } else {
    beat = stored;
    if (!beat) {
      // #2459: an ended story only replays what was written.
      if (run.state.ended) throw locked("This story has ended. It still opens to look at.");
      if (!writable(run, chapter, i)) throw conflict("This beat cannot be written yet.");
      if (unanswered(chapter)) throw needsAnswer();
      beat = await keepFailure(runId, ask, () =>
        cancellable(deps, runId, (signal) =>
          writeOnce(id, signal, () =>
            readOrGenerate(
              runId,
              () => readBeat(deps.store, runId, key, i),
              () => generateBeat(deps, runId, key, i, { debugMode, review, signal }),
            ),
          ),
        ),
      );
    }
  }
  if (!beat.shown) {
    // On screen from now on: a beat the lookahead wrote is not, until it is served. A rupture opens no route beat that
    // was never shown (ruptureHolds), and the Rewrite of the scene before it stops once it is.
    beat = await runForeground(id, () =>
      deps.store.updateDoc(runDocTarget("beat", id), normalizeBeat, (current) =>
        current && !current.shown ? { ...current, shown: true as const } : current,
      ),
    );
    if (!beat) throw conflict("This scene changed. Open it again.");
  }
  // #2646: reveal any spoilered alternate form once the scene that wears it is actually served to the reader.
  if (beat.wear) {
    for (const lookId of Object.values(beat.wear)) {
      if (parseAltFormItemId(lookId)) await revealAlternateForm(deps, runId, lookId);
    }
  }
  // A rewrite of the scene just read to its end took that read back, so it is the one being read again.
  const progress = run.state.chapters[key];
  const frontier = !ended && !progress?.completed && (rewrite || i >= (progress?.beatsRead ?? 0));
  if (frontier) {
    // generateBeat may itself run inside the foreground queue. Await its place registration only after that lock
    // has been released; the reader's first art response must distinguish pending from no image/description.
    await deps.art?.prepareScenePlaces?.(runId, beat, { debugMode, review });
    beat = await prepareCg(deps, runId, beat, { debugMode, review });
  } else if (beat.places.some((place) => !run.world.places[placeKey(place.name, run.world.places)])) {
    // A scene served long after it was written records a place the story no longer holds (a world at its place limit
    // before 0.76.2, or a registration a restart lost); Paint would answer 404 for it otherwise. An ended story
    // records it without painting, so it keeps #2459's rule that it paints nothing new but its Paint works.
    await deps.art?.prepareScenePlaces?.(runId, beat, {
      debugMode,
      review,
      ...(ended ? { recordOnly: true } : {}),
    });
  }
  if (!ended) queueFaces(deps, runId, beat, debugMode);
  if (!ended && !run.state.chapters[key]?.completed) queueLookahead(deps, runId, chapter, beat, { debugMode, review });
  return beat;
}

// The first-play pick

/** What a pick changed between them: `remembered` per the rules, and with which love interests. */
interface Remembered {
  remembered: boolean;
  rememberedBy: LiId[];
}

const NOTHING_REMEMBERED: Remembered = { remembered: false, rememberedBy: [] };

/** What a choice's pick changed: as Remembered, and how far it moved each love interest's affection (#2046). */
interface Picked extends Remembered {
  affection: AffectionChange[];
}

const NOTHING_PICKED: Picked = { ...NOTHING_REMEMBERED, affection: [] };

/** #2156: the node's `resolves`, without a grievance he holds against her unless this is that grievance's repair. */
function resolvesIn(state: RunState, chapter: Chapter, i: number): string[] {
  const held = Object.values(state.lis).flatMap((li) => (heldAgainst(li) ? [li.rupture!.grievanceId] : []));
  return (chapter.nodes[i]?.resolves ?? []).filter(
    (id) => !held.includes(id) || (chapter.kind === "repair" && id === chapter.grievance),
  );
}

/** A pick's effects on the state, in its chapter and beat (applyChoiceEffects; a pick already applied is a no-op). */
const applyPickTo = (
  state: RunState,
  chapter: Chapter,
  beat: Beat,
  choice: string,
  option: string,
  at: string,
  arc?: number,
) =>
  applyChoiceEffects(state, beat.effects[choice]?.[option] ?? [], {
    key: chapter.key,
    solo: isSoloMain(chapter),
    i: beat.i,
    choice,
    resolves: resolvesIn(state, chapter, beat.i),
    at,
    arc,
  });

/** #2156: a rupture-severity grievance he would hold, which may open his grievance with her. */
const mayOpenGrievance = (effects: readonly Effect[]) =>
  effects.some((effect) => effect.grievance?.by === "li" && effect.grievance.severity === "rupture");

/**
 * #2156: the story arc a pick in `chapter` lands in (his grievance opens once an arc): a main chapter's own, else the
 * newest arc, 0 before arcs. Looked up only when `may` (a pick could open one), so every other pick reads no arcs.
 */
async function arcOfPick(deps: BeatDeps, runId: string, chapter: Chapter, may: boolean): Promise<number | undefined> {
  if (!may) return undefined;
  const arcs = await listArcs(deps.store, runId);
  const own = chapter.arc ?? (chapter.number != null ? arcCovering(arcs, chapter.number)?.number : undefined);
  return own ?? arcs.at(-1)?.number ?? 0;
}

/** Applies a canonical pick's effects to the state once (the pick's `applied` entry). */
async function applyPick(
  deps: BeatDeps,
  runId: string,
  chapter: Chapter,
  beat: Beat,
  choiceId: string,
  optionId: string,
): Promise<Picked> {
  let outcome = NOTHING_PICKED;
  let undo: StateUndo | null = null;
  const at = new Date().toISOString();
  const arc = await arcOfPick(deps, runId, chapter, mayOpenGrievance(beat.effects[choiceId]?.[optionId] ?? []));
  const state = await deps.store.updateDoc(runDocTarget("state", stateId(runId)), normalizeState, (current) => {
    const {
      state: next,
      remembered,
      rememberedBy,
      affection,
    } = applyPickTo(current, chapter, beat, choiceId, optionId, at, arc);
    outcome = { remembered, rememberedBy, affection };
    // What the pick changed, so a Rewrite of this scene can take it back.
    undo = stateUndo("pick", current, next, { choice: choiceId });
    return next;
  });
  if (!state) throw runNotFound();
  const recorded = undo as StateUndo | null;
  if (!beat.applied[choiceId] || recorded) {
    await deps.store.updateDoc(runDocTarget("beat", beatId(runId, chapter.key, beat.i)), normalizeBeat, (current) =>
      current
        ? {
            ...current,
            applied: { ...current.applied, [choiceId]: true as const },
            ...(recorded ? { undo: [...(current.undo ?? []), recorded] } : {}),
          }
        : current,
    );
  }
  return outcome;
}

/**
 * POST .../beats/:i/choose {choice, option, own?}. The first pick of the first pending choice on the beat being read
 * is canon; its effects reach the state once. A replay of a small choice changes nothing; a big choice never changes.
 * `own` (#2146, with option OWN_OPTION) answers a big choice in the player's own words: a 400 on any other choice or
 * when blank, appended to the choice as its own option in the write that makes it canon, with no effects. The arc's
 * riddle (RIDDLE_CHOICE) takes one word, and its option's label says whether it was right, for the canon: the next
 * chapter plays out what follows (the client sees only the word, toBeatView).
 */
export async function chooseOption(
  deps: BeatDeps,
  runId: string,
  key: string,
  i: number,
  choiceId: string,
  optionId: string,
  own?: ChoiceOption["selection"],
): Promise<{ beat: Beat } & Picked> {
  const { run, chapter } = await load(deps, runId, key);
  let beat = await readBeat(deps.store, runId, key, i);
  if (!beat) throw notFound("beat");
  const choice = beat.choices.find((entry) => entry.id === choiceId);
  if (choice && own && choice.kind !== "big") {
    throw badRequest("Only a chapter's closing decision takes your own words.");
  }
  const riddle = choiceId === RIDDLE_CHOICE ? beat.riddle : undefined;
  if (riddle && own && (!oneWord(own.text) || own.text.trim().length > RIDDLE_ANSWER_MAX)) {
    throw badRequest("Answer in one word.");
  }
  const right = !!riddle && !!own && riddleKey(own.text) === riddleKey(riddle.answer);
  const who = run.player.name || "the protagonist";
  const words: ChoiceOption | null = own
    ? {
        id: OWN_OPTION,
        text: riddle
          ? right
            ? "Answered the riddle: right."
            : `Answered the riddle: wrong. The right answer was "${riddle.answer}"; ${who} does not know it yet.`
          : OWN_ANSWER_LABEL,
        selection: { kind: riddle ? "dialogue" : own.kind, text: own.text.replace(/\s+/gu, " ").trim() },
        segments: [],
      }
    : null;
  if (words && !words.selection.text) throw badRequest("Write what you say or do.");
  if (!choice || (!words && !choice.options.some((option) => option.id === optionId))) {
    throw notFound("choice");
  }
  const progress = run.state.chapters[key];
  const canon = beat.choiceCanon[choiceId];
  if (canon) {
    if (choice.kind === "big" && canon !== optionId) throw locked("That choice is made.");
    // A pick saved by a request that stopped before its effects: apply them now (exactly once by `applied`).
    const pending = !progress?.applied.includes(`${i}/${choiceId}`);
    const outcome = pending ? await applyPick(deps, runId, chapter, beat, choiceId, canon) : NOTHING_PICKED;
    return { beat: (await readBeat(deps.store, runId, key, i)) ?? beat, ...outcome };
  }
  // A choice past an Ease off cut is never canon, even while the cut beat is not counted as read yet.
  const pastCut = (stored: Beat) => !!stored.easedOff && choice.at > stored.easedOff.at;
  const closed = !!progress?.completed || (progress?.beatsRead ?? 0) > i || pastCut(beat);
  if (closed) {
    if (choice.kind === "big") throw locked("That choice is made.");
    return { beat, ...NOTHING_PICKED };
  }
  if ((progress?.beatsRead ?? 0) !== i) throw conflict("Choices are made on the beat being read.");
  if (forgePendingChoice(beat)?.id !== choiceId) throw conflict("An earlier choice in this beat comes first.");
  const checked = beat;
  beat =
    (await deps.store.updateDoc(runDocTarget("beat", beatId(runId, key, i)), normalizeBeat, (current) => {
      if (!current) throw notFound("beat");
      // A rewrite saved since this beat was read has other choices: the pick was made on a scene that is gone.
      if (current.written.at !== checked.written.at) throw conflict("This scene changed. Open it again.");
      if (current.choiceCanon[choiceId] || pastCut(current)) return current;
      const choices = words
        ? current.choices.map((entry) =>
            entry.id === choiceId ? { ...entry, options: [...entry.options, words] } : entry,
          )
        : current.choices;
      return { ...current, choices, choiceCanon: { ...current.choiceCanon, [choiceId]: optionId } };
    })) ?? beat;
  const picked = beat.choiceCanon[choiceId];
  // No pick saved: an Ease off cut the scene before this choice meanwhile, and the choice is closed as above.
  if (!picked || (picked !== optionId && choice.kind === "big")) {
    if (choice.kind === "big") throw locked("That choice is made.");
    return { beat, ...NOTHING_PICKED };
  }
  const outcome = await applyPick(deps, runId, chapter, beat, choiceId, picked);
  return { beat: (await readBeat(deps.store, runId, key, i)) ?? beat, ...outcome };
}

// The Confrontation's stances

/** Applies the beat's saved stances' effects to the state once (applyConfrontation; a replay is a no-op). */
async function applyStances(deps: BeatDeps, runId: string, chapter: Chapter, beat: Beat): Promise<Remembered> {
  let outcome = NOTHING_REMEMBERED;
  const at = new Date().toISOString();
  const arc = await arcOfPick(deps, runId, chapter, beat.confrontation?.ending === "walkout");
  const state = await deps.store.updateDoc(runDocTarget("state", stateId(runId)), normalizeState, (current) => {
    const { state: next, remembered, rememberedBy } = applyConfrontation(current, chapter, beat, at, arc);
    outcome = { remembered, rememberedBy };
    return next;
  });
  if (!state) throw runNotFound();
  return outcome;
}

/** The `applied` entries the saved moves earn: each Reveal's (Mirror's), and the ending's once reached. */
const stanceEffectKeys = (beat: Beat) => {
  const game = beat.confrontation;
  if (!game) return [];
  const spec = climaxSpec(game);
  return [
    ...game.picks.flatMap((stance, k) => (stance === spec.discloses ? [`${beat.i}/stance-${k + 1}`] : [])),
    ...(game.ending ? [`${beat.i}/${spec.noun}`] : []),
  ];
};

/** The stance result for round `round` of the saved game. */
function stanceResult(beat: Beat, round: number, outcome: Remembered): StanceResult {
  return { ...afterRound(beat.confrontation!, round), confrontation: toConfrontationView(beat)!, ...outcome };
}

/**
 * POST .../beats/:i/stance {round, stance}: the first-play move of round `round` (1–3) on the climax game being read
 * (a Confrontation's stance, a Closer's answer). It is saved on the beat once (the third with the ending its picks
 * reach), then its effects reach the state once. The same move again returns what it did; another move for a round
 * already played is a 409 `locked`; a move of the other game is a 400 that saves nothing. The ending queues the next
 * node.
 */
export async function chooseStance(
  deps: BeatDeps,
  runId: string,
  key: string,
  i: number,
  round: number,
  stance: ClimaxMove,
  mode: PaintMode,
): Promise<StanceResult> {
  const { run, chapter } = await load(deps, runId, key);
  const beat = await readBeat(deps.store, runId, key, i);
  const confrontation = beat?.confrontation;
  if (!beat || !confrontation) throw notFound("confrontation");
  // Before anything is saved: a move of the other game would make the stored game unreadable.
  if (!climaxSpec(confrontation).moves.includes(stance)) {
    throw badRequest(`"${stance}" is not a move of this ${climaxSpec(confrontation).noun}.`);
  }
  const taken = confrontation.picks[round - 1];
  if (taken) {
    if (taken !== stance) throw locked("That round is played.");
    // Saved by a request that stopped before its effects: they land now (exactly once by `applied`).
    const applied = run.state.chapters[key]?.applied ?? [];
    const pending = stanceEffectKeys(beat).some((entry) => !applied.includes(entry));
    const outcome = pending ? await applyStances(deps, runId, chapter, beat) : NOTHING_REMEMBERED;
    return stanceResult(beat, round, outcome);
  }
  const progress = run.state.chapters[key];
  if (beat.easedOff) throw conflict("This scene was eased off.");
  if (progress?.completed || (progress?.beatsRead ?? 0) > i) throw locked("That confrontation is over.");
  if ((progress?.beatsRead ?? 0) !== i) throw conflict("Stances are taken in the confrontation being read.");
  if (round !== confrontation.picks.length + 1) throw conflict("An earlier round comes first.");
  const saved = await deps.store.updateDoc(runDocTarget("beat", beatId(runId, key, i)), normalizeBeat, (current) => {
    const game = current?.confrontation;
    if (!current || !game) throw notFound("beat");
    // A rewrite saved since this beat was read is another argument: the stance was taken in one that is gone.
    if (current.written.at !== beat.written.at) throw conflict("This scene changed. Open it again.");
    if (current.easedOff) throw conflict("This scene was eased off.");
    // Another request took this round first: keep its stance.
    if (game.picks.length >= round) return current;
    if (game.picks.length !== round - 1) throw conflict("An earlier round comes first.");
    const picks = [...game.picks, stance];
    const ending = picks.length === game.rounds.length ? endingOf(game, picks) : undefined;
    return { ...current, confrontation: { ...game, picks, ...(ending ? { ending } : {}) } };
  });
  if (!saved?.confrontation) throw notFound("beat");
  if (saved.confrontation.picks[round - 1] !== stance) throw locked("That round is played.");
  const outcome = await applyStances(deps, runId, chapter, saved);
  if (saved.confrontation.ending) queueLookahead(deps, runId, chapter, saved, mode);
  return stanceResult(saved, round, outcome);
}

// Reading, and the end of a chapter

/** The first-play picks a beat's canon holds: each choice picked, up to its Ease off cut. */
export const canonPicks = (
  beat: Pick<Beat, "choices" | "choiceCanon" | "easedOff">,
): Array<[choice: string, option: string]> => {
  const cut = beat.easedOff?.at ?? Infinity;
  return beat.choices.flatMap((choice) => {
    const option = beat.choiceCanon[choice.id];
    return choice.at <= cut && option ? [[choice.id, option] as [string, string]] : [];
  });
};

const readUnit = (deps: BeatDeps, runId: string, li: LiId) => deps.store.readDoc(unitId(runId, li), normalizeUnit);

/**
 * How the chapter's climax (its one Confrontation or Closer node: a main chapter's is the last or second-to-last, a
 * route chapter's comes before its gate, a repair has none) ended, for its Lead's pay, when `beat` is the chapter's
 * last node; undefined otherwise, or when it has none or it reached no ending.
 */
async function climaxEnding(
  deps: BeatDeps,
  runId: string,
  chapter: Chapter,
  beat: Beat,
): Promise<ClimaxEnding | undefined> {
  if (beat.i !== chapter.nodes.length - 1) return undefined;
  const node = chapter.nodes.find((entry) => entry.kind === "confrontation" || entry.kind === "closer");
  if (!node) return undefined;
  const game = node.i === beat.i ? beat : await readBeat(deps.store, runId, chapter.key, node.i);
  return game?.confrontation?.ending;
}

/**
 * Counts `beat` as read to its end, once and in order (S/state/rewards.ts readBeatToEnd: its Starlight, and on the
 * chapter's last node the chapter's Starlight, its love interests' affection, ledgers and lastLead), with what a route
 * chapter's gate or a repair's resolving node does (S/state/stages.ts), all in one write. Starts memory upkeep in the
 * background when the chapter completes.
 */
async function finishBeat(
  deps: BeatDeps,
  runId: string,
  chapter: Chapter,
  beat: Beat,
  { debugMode, review }: PaintMode,
): Promise<ReadResult> {
  let outcome: Omit<ReturnType<typeof readBeatToEnd>, "state"> = { grants: [], chapterDone: false };
  let stageUp: ReadResult["stageUp"];
  let repaired: ReadResult["repaired"];
  let hisSide: ReadResult["hisSide"];
  let completedNow = false;
  let undo: StateUndo | null = null;
  const at = new Date().toISOString();
  // His secrets, for the gate (the stage it opens reveals each secret due by then). Bibles are not edited mid-read.
  const owner = chapter.kind === "route" && chapter.li ? await readUnit(deps, runId, chapter.li) : null;
  const canon = canonPicks(beat);
  // #2156: the arc a pick here opens a grievance in (none when a walkout or a grievance pick may open one).
  const arcOfGrievance = await arcOfPick(
    deps,
    runId,
    chapter,
    beat.confrontation?.ending === "walkout" ||
      mayOpenGrievance(canon.flatMap(([choice, option]) => beat.effects[choice]?.[option] ?? [])),
  );
  // #2155: the arc a big moment here would be his side's, and whether that side is written already (it spends the arc).
  const candidate = momentCandidate(chapter, beat);
  const arc = candidate ? hisSideArc(chapter, await listArcs(deps.store, runId)) : 0;
  const spent = !candidate || !!(await readChapter(deps.store, runId, hisSideKey(candidate, arc)));
  const climax = await climaxEnding(deps, runId, chapter, beat);
  // #2458: her friends who spoke in a main chapter this read may finish earn their friendship (payFriends).
  const heard =
    chapter.kind === "main" && beat.i === chapter.nodes.length - 1
      ? await friendsHeard(deps, runId, chapter, beat)
      : [];
  const state = await deps.store.updateDoc(runDocTarget("state", stateId(runId)), normalizeState, (current) => {
    // A pick saved on the beat whose effects never reached the state (its request stopped between the two writes, and
    // a reload shows it as made) lands in this same write, so no beat counts as read with a canon pick unapplied.
    // The pick's `applied` entry makes this a no-op for every other pick; the same goes for a Confrontation's stances.
    const picked = canon.reduce(
      (state, [choice, option]) => applyPickTo(state, chapter, beat, choice, option, at, arcOfGrievance).state,
      current,
    );
    const caughtUp = applyConfrontation(picked, chapter, beat, at, arcOfGrievance).state;
    // A rupture shuts his gate: it is not counted (no stage, no chapter grants) until a repair, whichever way it was
    // reached (a lookahead written before the rupture, an Ease off), unless the rupture opened in this very scene.
    if (gateShut(caughtUp, chapter, beat.i)) throw locked(ROUTE_LOCKED);
    const { state: read, ...rest } = readBeatToEnd(caughtUp, chapter, beat.i, { climax });
    outcome = rest;
    let next = read;
    stageUp = undefined;
    repaired = undefined;
    hisSide = undefined;
    if (countedNow(caughtUp, read, chapter.key, beat.i)) {
      const gate = passGate(next, chapter, beat.i, { secrets: owner?.bible?.secrets ?? [], at });
      const picks = canon.flatMap(([choice, option]) => beat.effects[choice]?.[option] ?? []);
      const heal = healRupture(gate.state, chapter, beat.i, at, picks);
      next = heal.state;
      if (gate.stageUp) stageUp = gate.stageUp;
      if (heal.repaired) repaired = heal.repaired;
      // #2156: a repair completed now pays its clearing, after the heal has closed his grievance.
      if (!caughtUp.chapters[chapter.key]?.completed && next.chapters[chapter.key]?.completed) {
        const cleared = payClearing(next, chapter);
        next = cleared.state;
        outcome = { ...outcome, grants: [...outcome.grants, ...cleared.grants] };
      }
      const moment = spent ? null : hisSideMomentOf(chapter, beat, { stageUp: gate.stageUp, repaired: heal.repaired });
      const his = moment?.li === candidate ? next.lis[moment.li] : undefined;
      // #2155: a moment counts once he is at Wound or beyond after it (reaching Wound counts itself).
      if (moment && his && his.stage >= HIS_SIDE_MIN_STAGE) {
        const ref = `${chapter.key}/${beat.i}`;
        next = noteHisSide(next, moment.li, { arc, ref, moment: moment.moment, at });
        hisSide = moment.li;
      }
    }
    completedNow = !current.chapters[chapter.key]?.completed && !!next.chapters[chapter.key]?.completed;
    if (completedNow && heard.length) {
      const paid = payFriends(next, heard);
      next = paid.state;
      outcome = { ...outcome, grants: [...outcome.grants, ...paid.grants] };
    }
    // #2155: the read that finishes the chapter says when a side of it waits, though its moment came on an earlier node
    // (the reader may have been left in between). A side is written only once its chapter is finished, so none is yet.
    if (completedNow && !hisSide) {
      const notes = Object.entries(next.lis);
      hisSide = notes.find(([, his]) => his.hisSide.some(({ ref }) => momentChapterKey(ref) === chapter.key))?.[0];
    }
    // What the read changed, so a Rewrite of this scene can take it back, unless it moved more than the scene.
    const blocked: StateUndo["blocked"] = completedNow
      ? "chapter"
      : stageUp
        ? "stage"
        : repaired
          ? "repair"
          : hisSide
            ? "his-side"
            : undefined;
    const appliedNow = (state: RunState, choice: string) =>
      !!state.chapters[chapter.key]?.applied.includes(`${beat.i}/${choice}`);
    const covers = canon.flatMap(([choice]) =>
      !appliedNow(current, choice) && appliedNow(next, choice) ? [choice] : [],
    );
    undo = stateUndo("finish", current, next, {
      ...(blocked ? { blocked } : {}),
      ...(covers.length ? { covers } : {}),
    });
    return next;
  });
  if (!state) throw runNotFound();
  const recorded = undo as StateUndo | null;
  if (recorded) {
    await deps.store.updateDoc(runDocTarget("beat", beatId(runId, chapter.key, beat.i)), normalizeBeat, (current) =>
      current ? { ...current, undo: [...(current.undo ?? []), recorded] } : current,
    );
  }
  // #2459: the read that ends the story (the epilogue's last) starts no side sprites and no memory upkeep.
  if (!state.ended) await noteSideSpeakers(deps, runId, chapter.key, beat, { debugMode, review });
  if (completedNow && deps.memory && !state.ended) {
    void Promise.resolve(deps.memory.maintain({ runId, debugMode })).catch((error: unknown) =>
      deps.runtime.logger.warn(
        "[otome-forge] Memory upkeep after %s stopped: %s",
        chapter.key,
        error instanceof Error ? error.message : String(error),
      ),
    );
  }
  return {
    grants: outcome.grants,
    starlight: state.wallet.starlight,
    chapterDone: outcome.chapterDone,
    ...(stageUp ? { stageUp } : {}),
    ...(repaired ? { repaired } : {}),
    ...(hisSide ? { hisSide } : {}),
    ...(recorded?.blocked ? { rewritable: false } : {}),
  };
}

/** True once every choice in the beat up to `through` has its first-play pick. */
const settledThrough = (beat: Beat, through: number) =>
  beat.choices.every((choice) => choice.at > through || !!beat.choiceCanon[choice.id]);

/**
 * POST .../beats/:i/read {segment}: the furthest segment read (skip-read starts there). Reaching the last segment with
 * every choice made, or the cut of an eased-off beat, finishes the beat (finishBeat).
 */
export async function readTo(
  deps: BeatDeps,
  runId: string,
  key: string,
  i: number,
  segment: number,
  mode: PaintMode,
): Promise<ReadResult> {
  const { run, chapter } = await load(deps, runId, key);
  const beat = await readBeat(deps.store, runId, key, i);
  if (!beat) throw notFound("beat");
  if (await ruptureHolds(deps, runId, chapter, run.state, i, beat)) throw locked(ROUTE_LOCKED);
  // A Confrontation's position indexes its mainline (the opening, the shown rounds' lines, the ending).
  const end = beat.easedOff?.at ?? confrontationMainline(beat) - 1;
  const reached = Math.max(0, Math.min(end, Math.trunc(segment)));
  if (reached > beat.readThrough) {
    await deps.store.updateDoc(runDocTarget("beat", beatId(runId, key, i)), normalizeBeat, (current) =>
      current ? { ...current, readThrough: Math.max(current.readThrough, reached) } : current,
    );
  }
  // A Confrontation is read to its end once its ending is reached (the client reads the opening, then the rounds).
  const unsettled = beat.confrontation ? !beat.confrontation.ending : !settledThrough(beat, end);
  // #2459: once the story has ended, a chapter left unfinished is read again but never counted (no pay, no progress).
  if (reached < end || (!beat.easedOff && unsettled) || run.state.ended) {
    return { grants: [], starlight: run.state.wallet.starlight, chapterDone: false };
  }
  return finishBeat(deps, runId, chapter, beat, mode);
}

/** A node eased off before anything was written (its scene was declined): no lines, cut at the start. */
function unwrittenBeat(key: string, node: ChapterNode): Beat {
  return {
    key,
    i: node.i,
    kind: node.kind,
    places: [],
    segments: [],
    choices: [],
    choiceCanon: {},
    effects: {},
    applied: {},
    musicMood: node.kind === "confrontation" ? "tense" : "tender",
    readThrough: 0,
    easedOff: { at: 0 },
    written: { at: new Date().toISOString(), connectionId: "", model: "" },
    rewrites: 0,
  };
}

/**
 * POST .../beats/:i/ease-off {segment}: ends the scene at that segment, or at the last choice already picked, with no
 * model call. Its canon is cut there and closed with the marker, the beat counts as read, and the lookahead written
 * from the uncut scene is removed. The declined panel eases off a node that was never written the same way. The
 * suggestions are the chapter's content tags that are still allowed, to offer "Veil this from now on".
 */
export async function easeOff(
  deps: BeatDeps,
  runId: string,
  key: string,
  i: number,
  segment: number,
  mode: PaintMode,
): Promise<{ beat: Beat; veilSuggestions: LimitId[] } & ReadResult> {
  const { run, chapter } = await load(deps, runId, key);
  const node = chapter.nodes[i];
  if (!node) throw notFound("beat");
  const progress = run.state.chapters[key];
  const current = await readBeat(deps.store, runId, key, i);
  if (!current?.easedOff && (progress?.completed || (progress?.beatsRead ?? 0) !== i)) {
    throw conflict("Only the beat being read can be eased off.");
  }
  // A beat on screen can be eased off. One never written or never shown cannot be skipped past a rupture's lock, nor
  // his gate counted while it stands: refused here before anything is cut (and again in finishBeat's write).
  if (await ruptureHolds(deps, runId, chapter, run.state, i, current)) throw locked(ROUTE_LOCKED);
  // #2503: nor can one never written be read past the chapter's questions, as serveBeat writes none while they wait.
  if (!current && unanswered(chapter)) throw needsAnswer();
  const at = Math.max(0, Math.min((current ? confrontationMainline(current) : 0) - 1, Math.trunc(segment)));
  // At once, never behind the queue: a lookahead still being written from the uncut scene is not saved (generateBeat
  // checks the beat it follows before saving), and one already saved is removed here. A node the model declined has
  // no beat: it is saved as cut before its first line, so the story goes on from its aftermath without it (a write of
  // it still running keeps this one, since a first write never replaces a stored beat).
  const beat = await deps.store.mutateDoc(runDocTarget("beat", beatId(runId, key, i)), normalizeBeat, (stored) => {
    if (!stored) return unwrittenBeat(key, node);
    if (stored.easedOff) return stored;
    // Never before a pick already saved (a stale tab can ask for that): its effects are in the state, so its choice
    // stays in the canon. chooseOption saves no pick past a cut, so every pick is canon either way.
    const picked = stored.choices.filter((choice) => stored.choiceCanon[choice.id]).map((choice) => choice.at);
    const cut = Math.max(at, ...picked);
    return { ...stored, easedOff: { at: cut }, readThrough: Math.max(stored.readThrough, cut) };
  });
  if (!beat) throw notFound("beat");
  const { art } = deps;
  if (beat.cg?.film && art?.dropFilm) inBackground(deps, beat, "release", () => art.dropFilm!(runId, beat));
  // By where the reading stands, not by whether the beat was cut before: a retry of an Ease off that stopped after
  // saving its cut still removes the lookahead written from the uncut scene. Until the beat counts as read, no beat
  // after it can hold a pick (chooseOption needs it read), so nothing canon is lost. A Confrontation past its ending
  // keeps its canon, and with it the lookahead its ending queued.
  if (!progress?.completed && (progress?.beatsRead ?? 0) <= i && cutShort(beat)) {
    await dropBeatsAfter(deps, runId, chapter, i);
  }
  const world = await deps.store.readDoc(worldId(runId), normalizeWorld);
  const limits = world && effectiveContent(world.content).limits;
  const veilSuggestions = chapter.tags.filter(
    (tag): tag is LimitId => (LIMIT_IDS as readonly string[]).includes(tag) && limits?.[tag as LimitId] === "allow",
  );
  const read = await finishBeat(deps, runId, chapter, beat, mode);
  return { beat, veilSuggestions, ...read };
}

// Edit lines (#2924)

/**
 * `line` with the player's words and speaker; unchanged, the same line. Changed, it counts one more edit (its voice is
 * made again) and keeps what still fits it: its place, exits and haptics; its face while someone says or thinks it;
 * its words with Emotion cues (`voiced`) while it is said with the same words; its sound while it is narration; and its
 * voice (`gender`) while the speaker stays, else the new speaker's from another line of the scene.
 */
function editedLine(
  line: Segment,
  { speaker, text, thought }: Pick<LineEdit, "speaker" | "text" | "thought">,
  voiceOf: (speaker: string) => string | undefined,
): Segment {
  if (line.speaker === speaker && line.text === text && !!line.thought === thought) return line;
  const {
    speaker: _speaker,
    text: _text,
    thought: _thought,
    expression,
    gender,
    voiced,
    sound,
    edited,
    ...kept
  } = line;
  const voice = speaker === line.speaker ? gender : voiceOf(speaker);
  return {
    speaker,
    text,
    ...(thought ? { thought: true } : {}),
    ...kept,
    ...(expression && speaker ? { expression } : {}),
    ...(voice && speaker ? { gender: voice } : {}),
    ...(voiced && speaker && !thought && text === line.text ? { voiced } : {}),
    ...(sound && !speaker && !thought ? { sound } : {}),
    edited: (edited ?? 0) + 1,
  };
}

/**
 * #2924: the beat with the player's edits made, in order. A line is named by its place in the mainline, or with
 * `choice` and `option` in that option's branch. A speaker is "" (narration, or with `thought` the protagonist's
 * thoughts), one of `cast` or anyone who already speaks in the scene. A line the beat does not hold, an empty line or
 * a speaker it does not know is a 400, and nothing is saved.
 */
export function withEditedLines(beat: Beat, edits: readonly LineEdit[], cast: Iterable<string>): Beat {
  const lines = linesOf(beat);
  const known = new Set([...cast, ...lines.map((line) => line.speaker)].map((name) => name.trim()).filter(Boolean));
  const voiceOf = (speaker: string) => lines.find((line) => line.speaker === speaker && line.gender)?.gender;
  const segments = [...beat.segments];
  const choices = beat.choices.map((choice) => ({
    ...choice,
    options: choice.options.map((option) => ({ ...option, segments: [...option.segments] })),
  }));
  for (const edit of edits) {
    const branch = edit.choice !== undefined || edit.option !== undefined;
    const list = branch
      ? choices.find((choice) => choice.id === edit.choice)?.options.find((option) => option.id === edit.option)
          ?.segments
      : segments;
    const line = list?.[edit.at];
    if (!list || !line) throw badRequest("That line isn't in this scene.");
    const speaker = edit.speaker.trim();
    const text = edit.text.trim();
    if (!text) throw badRequest("A line needs words.");
    if (speaker && !known.has(speaker)) throw badRequest("Only someone in the story can say a line.");
    list[edit.at] = editedLine(line, { speaker, text, thought: edit.thought }, voiceOf);
  }
  return { ...beat, segments, choices };
}

/**
 * POST .../beats/:i/lines {rewrites, lines} (#2924): the player's words and speakers for lines of a scene on screen,
 * with no model call. `rewrites` is the version of the scene they edited, so one rewritten since is a 409, as are a
 * scene never shown and a Confrontation or a Closer (its rounds are not the beat's lines). Their names, the
 * protagonist's, every love interest's and every friend's may speak. In a chapter still being read, a scene written
 * ahead from the old lines is removed, so it is written from the new ones when the reader asks for it (as after Ease
 * off): however many edits come first, that is one call.
 */
export async function editLines(
  deps: BeatDeps,
  runId: string,
  key: string,
  i: number,
  rewrites: number,
  edits: readonly LineEdit[],
): Promise<Beat> {
  const [run, chapter] = await Promise.all([readRun(deps.store, runId), readChapter(deps.store, runId, key)]);
  if (!run) throw runNotFound();
  if (!chapter?.nodes[i]) throw notFound("beat");
  const cast = [
    run.player.name,
    ...run.units.map((unit) => unit.name),
    ...(run.friends ?? []).map((unit) => unit.name),
  ];
  const beat = await deps.store.updateDoc(runDocTarget("beat", beatId(runId, key, i)), normalizeBeat, (stored) => {
    if (!stored) return stored;
    if (!stored.shown) throw conflict("Only a scene you have read can be edited.");
    if (stored.rewrites !== rewrites) throw conflict("This scene was rewritten since.");
    if (stored.confrontation) throw conflict("A Confrontation's or a Closer's lines can't be edited.");
    return withEditedLines(stored, edits, cast);
  });
  if (!beat) throw notFound("beat");
  if (run.state.chapters[key]?.completed) {
    // Also advance the state revision when the summary is still in flight. Its writer will
    // have to recheck this chapter before a late disclosure can be saved.
    await deps.store.updateDoc(runDocTarget("state", stateId(runId)), normalizeState, async (state) => {
      const progress = state.chapters[key];
      if (
        !progress?.completed ||
        !Object.values(state.lis).some((li) => li.learned?.some((entry) => entry.ref === key))
      )
        return state;
      const [source] = await readStorySources(
        deps.store,
        runId,
        { ...state, chapters: { [key]: progress } },
        run.player.name,
      );
      if (!source) return state;
      const proofs = remainingProofs(source);
      const lis = { ...state.lis };
      for (const [id, current] of Object.entries(lis)) {
        if (!current.learned) continue;
        const learned = current.learned.filter((entry) => entry.ref !== key || proofs.get(entry.proof)?.includes(id));
        if (learned.length !== current.learned.length) {
          const { learned: _old, ...rest } = current;
          lis[id] = learned.length ? { ...rest, learned } : rest;
        }
      }
      return { ...state, lis };
    });
  } else {
    // At most one scene is written ahead, and none after a scene not written yet.
    for (let next = i + 1; next < chapter.nodes.length; next += 1) {
      const ahead = await readBeat(deps.store, runId, key, next);
      if (!ahead) break;
      if (ahead.shown || hasCanon(ahead) || ahead.readThrough > 0 || ahead.easedOff) continue;
      const dropped = await deps.store.takeDoc(beatId(runId, key, next), normalizeBeat);
      if (dropped) releaseArt(deps, runId, dropped);
      break;
    }
  }
  return beat;
}
