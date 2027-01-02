// Otome Hearth: the reader's pure logic. A beat's mainline with each picked option's selection and branch spliced in,
// the choice waiting at a line, which lines were read before (skip-read), who is on stage with which face, how long
// Auto waits, and whose rupture holds a route chapter.
// Choices follow the kit (player-choices-client.mjs): first play is canon. A big choice, once made, is kept on every
// read. A small choice picked on an earlier read is offered again on a replay, so its branches can be seen with no
// state change; on a resumed first read its canon pick is kept. An eased-off beat shows what the server's canon keeps:
// up to its cut, with a pick made at the cut, and nothing offered there.
import type {
  BeatState,
  BeatView,
  CgFilm,
  CgLine,
  ChapterView,
  ChoiceOption,
  ConfrontationView,
  ForgeChoice,
  Grant,
  HapticCue,
  LiId,
  LineEdit,
  OtomeErrorCode,
  Paint,
  PlaceArt,
  RunLiView,
  SceneArt,
  Segment,
  WorldView,
} from "../shared/api-types";
import { CLIMAX_MOVES } from "../shared/arcs";
import { isFace, sameName, type Face } from "../shared/faces";
import { placeKey, roomKeys, samePlace } from "../shared/places";

/** Milliseconds per character while a line types itself out (none under reduced motion). */
export const TYPE_MS = 22;

/** How long Auto waits after a line has finished typing: time to read it, within 1.6–9 s. */
export function autoDelay(text: string): number {
  return Math.min(9_000, 1_600 + 48 * Array.from(text).length);
}

/** The server's marker on an eased-off beat's canon; the reader shows its own aftermath line instead. */
const EASE_OFF_MARKER = "[The scene was cut short by the player.";

export type Picks = Record<string, string>;

export interface ReaderLine {
  /** The mainline segment the line belongs to (a selection and its branch share their choice's `at`). */
  main: number;
  /** The line's place in the reader (selection, branch and aftermath lines included). */
  kind: "segment" | "selection" | "branch" | "aftermath";
  segment: Segment;
  /** The choice and option a selection or branch line came from. */
  choiceId?: string;
  optionId?: string;
}

export interface Timeline {
  lines: ReaderLine[];
  /** Line index → the choice whose options follow that line, while it has no pick. */
  pending: Map<number, ForgeChoice>;
}

/** The option a choice shows as picked: a big choice's canon, a small choice's pick on this read. */
export function selectedOption(beat: Pick<BeatView, "choiceCanon">, choice: ForgeChoice, picks: Picks) {
  const id = choice.kind === "big" ? beat.choiceCanon[choice.id] : picks[choice.id];
  return choice.options.find((option) => option.id === id) ?? null;
}

/** The option first play made canon, if any (a replay marks it "Your first choice"). */
export function canonOption(beat: Pick<BeatView, "choiceCanon">, choice: ForgeChoice) {
  return choice.options.find((option) => option.id === beat.choiceCanon[choice.id]) ?? null;
}

/** The small-choice picks a beat opens with: its canon on a first read (resumed), none on a replay. */
export function initialPicks(beat: Pick<BeatView, "choiceCanon">, replay: boolean): Picks {
  return replay ? {} : { ...beat.choiceCanon };
}

/**
 * The lines in reading order: each mainline segment, then (when its choice has a pick) the protagonist's selection
 * and the option's branch. An eased-off beat stops at its cut and ends on the aftermath line. A choice at the cut
 * keeps the pick made before the Ease off (this read's, or else first play's), as the server's canon does
 * (S/story/canon.ts canonicalSegments), and offers nothing.
 */
export function buildTimeline(beat: BeatView, picks: Picks, protagonist: string): Timeline {
  const lines: ReaderLine[] = [];
  const pending = new Map<number, ForgeChoice>();
  const last = beat.segments.length - 1;
  const cut = beat.easedOff ? Math.min(Math.max(0, beat.easedOff.at), last) : last;
  for (let main = 0; main <= cut; main += 1) {
    const segment = beat.segments[main]!;
    if (segment.text.startsWith(EASE_OFF_MARKER)) continue;
    lines.push({ main, kind: "segment", segment });
    const choice = beat.choices.find((item) => item.at === main);
    if (!choice) continue;
    const atCut = !!beat.easedOff && main === cut;
    const option = selectedOption(beat, choice, picks) ?? (atCut ? canonOption(beat, choice) : null);
    if (!option) {
      if (!atCut) pending.set(lines.length - 1, choice);
      continue;
    }
    lines.push({
      main,
      kind: "selection",
      choiceId: choice.id,
      optionId: option.id,
      segment: {
        speaker: option.selection.kind === "dialogue" ? protagonist : "",
        text: option.selection.text,
        ...(segment.place ? { place: segment.place } : {}),
      },
    });
    for (const branch of option.segments) {
      lines.push({ main, kind: "branch", choiceId: choice.id, optionId: option.id, segment: branch });
    }
  }
  // A scene eased off from the declined panel has no lines: its aftermath stands at segment 0.
  if (beat.easedOff) lines.push({ main: Math.max(0, cut), kind: "aftermath", segment: { speaker: "", text: "" } });
  return { lines, pending };
}

/**
 * A line's ref, one per line of each version of a beat: `${base}/${segment}`, then `:${optionId}+n` for a picked
 * option's lines after its segment (its selection is +0), or `+aftermath`. `base` is `${chapterKey}/${node}r${rewrites}`.
 * The backlog's favourites and the voice cache key both use it.
 */
export function lineRef(timeline: Timeline, index: number, base: string): string {
  const line = timeline.lines[index];
  if (!line) return `${base}/0`;
  const first = timeline.lines.findIndex((item) => item.main === line.main && item.kind !== "segment");
  const own = line.kind === "segment" ? "" : line.optionId ? `:${line.optionId}+${index - first}` : `+${line.kind}`;
  return `${base}/${line.main}${own}`;
}

/** #2924: where a line is saved in its beat: its place in the mainline, or with `choice` and `option` in a branch. */
export type LineAddress = Pick<LineEdit, "choice" | "option" | "at">;

/**
 * #2924: where line `index` of the timeline is saved, for Edit lines: its mainline segment, or its place in the picked
 * option's branch. Null for the protagonist's pick (its selection) and the aftermath, which are no saved lines.
 */
export function lineAddress(timeline: Timeline, index: number): LineAddress | null {
  const line = timeline.lines[index];
  if (line?.kind === "segment") return { at: line.main };
  if (line?.kind !== "branch" || !line.choiceId || !line.optionId) return null;
  const selection = timeline.lines.findIndex((item) => item.main === line.main && item.kind === "selection");
  return { choice: line.choiceId, option: line.optionId, at: index - selection - 1 };
}

/** #2924: the saved line an address names in the beat, or null. */
export function lineAt(beat: Pick<BeatView, "segments" | "choices">, address: LineAddress): Segment | null {
  const list =
    address.choice === undefined
      ? beat.segments
      : beat.choices
          .find((choice) => choice.id === address.choice)
          ?.options.find((option) => option.id === address.option)?.segments;
  return list?.[address.at] ?? null;
}

/**
 * #2924: who may say a line in Edit lines, each once: the protagonist first, then each of `cast` (the love interests
 * and her friends), then anyone else who speaks in `lines` (a side character), as the server allows.
 */
export function lineSpeakers(protagonist: string, cast: ReadonlyArray<{ name: string }>, lines: readonly Segment[]) {
  const names: string[] = [];
  for (const name of [protagonist, ...cast.map((member) => member.name)]) {
    if (name.trim() && !names.includes(name.trim())) names.push(name.trim());
  }
  for (const line of lines) {
    const speaker = line.speaker.trim();
    if (speaker && !names.some((name) => name === speaker || sameName(speaker, name))) names.push(speaker);
  }
  return names;
}

/**
 * #2924: a line's speaker as Edit lines offers it: "narration", or `say:<n>` and `think:<n>` for `speakers[n]`
 * (lineSpeakers'). A thought with no speaker is the protagonist's (`think:0`), as voiceOf reads it.
 */
export function speakerPick(segment: Segment, speakers: readonly string[]): string {
  const speaker = segment.speaker.trim();
  const kind = segment.thought === true ? "think" : "say";
  if (!speaker) return kind === "think" ? "think:0" : "narration";
  const exact = speakers.indexOf(speaker);
  return `${kind}:${
    exact >= 0
      ? exact
      : Math.max(
          0,
          speakers.findIndex((name) => sameName(speaker, name)),
        )
  }`;
}

/**
 * #2924: what Edit lines sends for a line given a speaker pick (speakerPick's form) and its words, or null when
 * neither changed. A line that stays its speaker's keeps the name as written ("Kai" for Kai Arlen).
 */
export function lineEditOf(
  segment: Segment,
  address: LineAddress,
  pick: string,
  words: string,
  speakers: readonly string[],
): LineEdit | null {
  const text = words.trim();
  const before = speakerPick(segment, speakers);
  if (pick === before && text === segment.text) return null;
  const [kind, index] = pick.split(":");
  const samePerson = kind !== "narration" && before.endsWith(`:${index}`) && !!segment.speaker.trim();
  const speaker =
    pick === before || samePerson ? segment.speaker : kind === "narration" ? "" : (speakers[Number(index)] ?? "");
  return { ...address, speaker, text, thought: kind === "think" };
}

/**
 * What the toys do at line `index`: the newest line up to it that carries haptic cues, by its index (null before
 * the first, and from a line of stops on). A line's cues replace every cue before it, and each beat starts still.
 * #2587: a goodnight's lines are read the same way, so it takes any lines that hold a segment.
 */
export function hapticAt(
  timeline: { lines: readonly { segment: Pick<Segment, "haptic"> }[] },
  index: number,
): { index: number; cues: HapticCue[] } | null {
  for (let at = Math.min(index, timeline.lines.length - 1); at >= 0; at -= 1) {
    const cues = timeline.lines[at]!.segment.haptic;
    if (!cues?.length) continue;
    return cues.some((cue) => cue.action !== "stop") ? { index: at, cues } : null;
  }
  return null;
}

/** The choice id a Confrontation round's stances are offered under. */
export const stanceChoiceId = (round: number) => `round-${round}`;

/**
 * A climax game (a Confrontation, or a Closer: its view's `kind`) as a beat the reader plays like any other: its
 * mainline is the opening, each revealed round's lines, then the ending; each round ends on a choice of the game's four
 * moves, kept on every read once picked (first play is canon), so its line and the answer follow it. Rounds and the
 * ending are added as the server reveals them.
 */
export function confrontationBeat(view: ConfrontationView): BeatView {
  const moves = CLIMAX_MOVES[view.kind === "closer" ? "closer" : "confrontation"];
  const { li: _li, opening, rounds, ending, ...beat } = view;
  const segments: Segment[] = [...(Array.isArray(opening) ? opening : [])];
  const choices: ForgeChoice[] = [];
  const choiceCanon: Record<string, string> = {};
  for (const round of Array.isArray(rounds) ? rounds : []) {
    segments.push(...(Array.isArray(round.his) ? round.his : []));
    // A round with no lines of its own still needs a line for its stances to follow.
    if (!segments.length || choices.some((choice) => choice.at === segments.length - 1)) {
      segments.push({ speaker: "", text: "…" });
    }
    const id = stanceChoiceId(round.round);
    const options: ChoiceOption[] = moves.flatMap((stance) => {
      const option = round.options?.[stance];
      return option
        ? [{ id: stance, text: option.label, selection: option.selection, segments: option.segments ?? [] }]
        : [];
    });
    choices.push({ id, kind: "big", at: segments.length - 1, options });
    if (round.picked) choiceCanon[id] = round.picked;
  }
  if (ending) segments.push(...ending.segments);
  return { ...beat, segments, choices, choiceCanon };
}

/** What the beat route answers: the beat, and a Confrontation node's stance game beside it. */
export type BeatResponse = { beat?: BeatView; confrontation?: ConfrontationView };

/** The reader's beat for a route's answer; a Confrontation becomes a beat of stances, its view kept beside it. */
export function readerBeat(response: BeatResponse): { beat: BeatView; confrontation?: ConfrontationView } {
  const view = response?.confrontation;
  if (view && Array.isArray(view.rounds)) return { beat: confrontationBeat(view), confrontation: view };
  if (response?.beat) return { beat: response.beat };
  throw new Error("The beat route answered without a beat");
}

/** #3154: where line `index` is, for a picture asked for on it. Null for the aftermath, which shows no moment. */
export function cgLineAt(timeline: Timeline | null, index: number): CgLine | null {
  const line = timeline?.lines[index];
  if (!line || line.kind === "aftermath") return null;
  const earlier = timeline.lines
    .slice(0, index)
    .flatMap((item) =>
      item.kind === "selection" && item.main < line.main && item.choiceId && item.optionId
        ? [[item.choiceId, item.optionId] as const]
        : [],
    );
  const picks = earlier.length ? { picks: Object.fromEntries(earlier) } : {};
  if (line.kind === "segment" || !line.choiceId || !line.optionId) return { at: line.main, ...picks };
  const pick = timeline.lines.findIndex((item) => item.main === line.main && item.kind === "selection");
  return { at: line.main, branch: { choice: line.choiceId, option: line.optionId, step: index - pick }, ...picks };
}

/** The line a key image opens on, or -1 when this read doesn't reach it (another option was picked). */
export function cgOpens(timeline: Timeline | null, cg: CgLine): number {
  const lines = timeline?.lines ?? [];
  if (!cg.branch) return lines.findIndex((line) => line.main >= cg.at);
  const { choice, option, step } = cg.branch;
  const pick = lines.findIndex(
    (line) => line.main === cg.at && line.kind === "selection" && line.choiceId === choice && line.optionId === option,
  );
  return pick >= 0 && lines[pick + step]?.optionId === option ? pick + step : -1;
}

/**
 * Whether the beat's key image is on screen at line `index`: from its own line (`at`) until the first later line that
 * moves the scene to another place, where that place's background takes over. Going back to its lines shows it
 * again. False with no key image or no line.
 */
export function cgOnLine(
  timeline: Timeline | null,
  cg: CgLine | null | undefined,
  index: number,
  places?: readonly PlaceArt[],
): boolean {
  const lines = timeline?.lines;
  if (!cg || !lines || index < 0 || index >= lines.length) return false;
  const opens = cgOpens(timeline, cg);
  if (opens < 0 || index < opens) return false;
  // The place the scene is in when the key image comes: the newest named up to its line.
  const placeAt = (at: number) =>
    lines
      .slice(0, at + 1)
      .reverse()
      .find((line) => line.segment.place)?.segment.place;
  const from = placeAt(opens);
  for (let at = opens + 1; at <= index; at += 1) {
    const place = lines[at]!.segment.place;
    if (!place || place === from) continue;
    if (!from || !samePlace(place, from) || placeEntry(places, place) !== placeEntry(places, from)) return false;
  }
  return true;
}

/** Prefer the exact saved name, then another spelling of it. For each, the scene and world can both have a copy. */
export function placeEntry(places: Iterable<PlaceArt> | null | undefined, name: string | undefined): PlaceArt | null {
  if (!name || !places) return null;
  const key = placeKey(name);
  const keys = roomKeys(name);
  let exact: PlaceArt | null = null;
  let fallback: PlaceArt | null = null;
  for (const entry of places) {
    if (typeof entry?.name !== "string") continue;
    if (placeKey(entry.name) === key) {
      if (readyUrl(entry.art)) return entry;
      exact ??= entry;
    } else if (!exact && roomKeys(entry.name).some((other) => keys.includes(other))) {
      if (!fallback || (!readyUrl(fallback.art) && readyUrl(entry.art))) fallback = entry;
    }
  }
  return exact ?? fallback;
}

/** The world's places, as a list. */
export const worldPlaces = (world: WorldView): PlaceArt[] => Object.values(world.places ?? {});

/** A paint's image URL once it is ready. */
/**
 * The picture a record shows: its own once ready, and the one a repaint kept on screen while the new one
 * paints and after it failed (the place, CG or side chip beside it offers Retry then).
 */
export const readyUrl = (paint: Paint | undefined | null): string | null => paint?.url || null;

/** True when an earlier read already passed the line (the beat's `readThrough` is the furthest mainline read). */
export function lineRead(line: ReaderLine, readThrough: number): boolean {
  return line.main < readThrough;
}

/**
 * Where Skip-read lands from line `from`: the first line not read before, or the next line a choice waits at, or the
 * last line when everything ahead was read. `from` itself when nothing can be skipped.
 */
export function skipTarget(timeline: Timeline, from: number, readThrough: number): number {
  if (timeline.pending.has(from)) return from;
  let target = from;
  for (let index = from + 1; index < timeline.lines.length; index += 1) {
    target = index;
    if (!lineRead(timeline.lines[index]!, readThrough) || timeline.pending.has(index)) break;
  }
  return target > from && lineRead(timeline.lines[from + 1]!, readThrough) ? target : from;
}

/** Where a beat opens: at its start, or (resuming a first read) at the first line not read before. */
export function openingLine(timeline: Timeline, readThrough: number, replay: boolean): number {
  if (replay || readThrough <= 0 || !timeline.lines.length) return 0;
  return skipTarget(timeline, 0, readThrough);
}

/** The love interest a line's speaker names, if any. */
export function speakerLi<L extends Pick<RunLiView, "name">>(segment: Segment, lis: readonly L[]): L | null {
  return segment.speaker ? (lis.find((li) => sameName(segment.speaker, li.name)) ?? null) : null;
}

export type Voice =
  | { kind: "narration" }
  /** The protagonist speaking, or (thought) her thoughts. */
  | { kind: "protagonist"; thought: boolean }
  /** A love interest speaking, or (thought) his rare inner line. */
  | { kind: "li"; li: RunLiView; thought: boolean }
  | { kind: "other"; name: string; thought: boolean };

/** Who a line belongs to. A thought with no speaker is the protagonist's. */
export function voiceOf(segment: Segment, lis: readonly RunLiView[], protagonist: string): Voice {
  const thought = segment.thought === true;
  if (!segment.speaker.trim()) return thought ? { kind: "protagonist", thought } : { kind: "narration" };
  if (sameName(segment.speaker, protagonist)) return { kind: "protagonist", thought };
  const li = speakerLi(segment, lis);
  return li ? { kind: "li", li, thought } : { kind: "other", name: segment.speaker.trim(), thought };
}

export interface OnStage {
  /** The love interest the face plate shows, or null when the story has none to show yet. */
  li: RunLiView | null;
  /** His face on his latest line; "" for his plain portrait. */
  face: Face | "";
  /** True while the current line is his. */
  speaking: boolean;
}

/**
 * Who is on stage at line `at`: the love interest who spoke last and has not left since (his face from that line; an
 * untagged line shows his plain portrait). A line's `exits` (#2024) takes them off the stage from that line on (after
 * it, when the line is their own) until they speak again; a beat with none keeps whoever spoke last. Before a love
 * interest's turn has been reached, show nobody: looking ahead would reveal a later arrival during the opening narration.
 */
export function onStageAt(lines: readonly ReaderLine[], at: number, lis: readonly RunLiView[]): OnStage {
  const gone = new Set<LiId>();
  for (let index = Math.min(at, lines.length - 1); index >= 0; index -= 1) {
    const segment = lines[index]!.segment;
    const li = speakerLi(segment, lis);
    if (li && !gone.has(li.id) && (index === at || !segment.exits?.includes(li.id))) {
      return { li, face: isFace(segment.expression) ? segment.expression : "", speaking: index === at };
    }
    for (const id of segment.exits ?? []) gone.add(id);
  }
  return { li: null, face: "", speaking: false };
}

/** The node a chapter opens at: the first not read to its end, or its start when every node was read. */
export function openingNode(beats: readonly { i: number; state: BeatState }[]): number {
  return beats.find((beat) => beat.state !== "read")?.i ?? 0;
}

/**
 * The love interest whose rupture holds this route chapter, when the server refused one of its scenes as `locked`: a
 * rupture keeps the next scene shut and the gate scene from being counted read until it is made right
 * (S/story/beats.ts ruptureHolds). Null for any other failure or chapter.
 */
export function ruptureHold(
  code: OtomeErrorCode | null,
  chapter: Pick<ChapterView, "kind" | "li"> | null | undefined,
): LiId | null {
  return code === "locked" && chapter?.kind === "route" && chapter.li ? chapter.li : null;
}

/** A read's grants, summed: Starlight, and each love interest's affection. */
export function sumGrants(grants: readonly Grant[]) {
  const affection = new Map<string, number>();
  let starlight = 0;
  for (const grant of grants) {
    starlight += grant.starlight ?? 0;
    if (grant.li && grant.affection) affection.set(grant.li, (affection.get(grant.li) ?? 0) + grant.affection);
  }
  return { starlight, affection: [...affection].map(([li, amount]) => ({ li, amount })) };
}

/**
 * #2509: the looks the stage stands the love interests in (SceneArt.looks): this scene's once its art read answered,
 * and until then, within the same chapter, the last scene's, so nobody flashes back into their Home look between
 * scenes. Undefined (everyone in their Home look) before any read, or while the last one was another chapter's.
 * `chapterPrefix` is the scene ids' start for this chapter (`${runKey}:${chapterKey}/`).
 * ponytail: a chapter's first scene still shows Home looks until its read answers; the upgrade path is the scene's
 * looks on the beat view.
 */
export function stageLooks(
  scene: { id: string; art: Pick<SceneArt, "looks"> } | null,
  sceneId: string,
  chapterPrefix: string,
): SceneArt["looks"] {
  if (!scene) return undefined;
  return scene.id === sceneId || scene.id.startsWith(chapterPrefix) ? scene.art.looks : undefined;
}

/** #3169: what the reader knows when it asks what to do with a key image's film (filmStep). */
export interface FilmMoment {
  /** The film of the key image on screen; none without one, or once another place is on screen. */
  film: CgFilm | null | undefined;
  /** The picture under it is painted and its own paint did not fail or stop (its Retry then makes both). */
  pictureReady: boolean;
  /** The picture has just come: its pan is due. */
  intro: boolean;
  /** Reduced motion: no film starts by itself. */
  reducedMotion: boolean;
  /** Its film was watched (or skipped, or could not be shown) in this visit. */
  watched: boolean;
  /** The player tapped Play. */
  asked: boolean;
  /** The player tapped Wait on this line. */
  waiting: boolean;
  /** The line's voice is still to come or speaking: a film waited for starts after it. */
  speaking: boolean;
  /** A new film can be made: animated scenes are on, and the story has not ended. */
  canMake: boolean;
  /** Its whole file is here (hooks/use-film-file.ts), so it plays through without waiting for the connection. */
  loaded: boolean;
}

/**
 * #3169: whether the film plays now, whether the reader stays on the line for it, and what is said about it over the
 * picture: that it is being made (with Wait), that it is loading, that it can be watched (Play), or that it failed or
 * stopped (Try again). It plays by itself in the pan's place when it is ready as the picture comes, and once it is ready
 * for a player who waits, after the line's voice; never before its whole file is here. While the pan plays, nothing is
 * said; `late` says the pan is on only because the film still loads, so the reader waits on the line when it ends. One
 * made again, or that failed to be, offers the film it had until that is watched.
 */
export function filmStep(moment: FilmMoment): {
  playing: boolean;
  held: boolean;
  offer: "making" | "loading" | "play" | "again" | null;
  late?: boolean;
} {
  const { film, watched, intro, reducedMotion, waiting } = moment;
  if (!film) return { playing: false, held: false, offer: null };
  const unseen = !!film.url && !watched;
  const awaited = !reducedMotion && unseen && waiting && film.state === "ready";
  const byItself = (!reducedMotion && unseen && intro) || (awaited && !moment.speaking);
  const due = byItself || (!!film.url && moment.asked);
  const late = due && film.state === "ready";
  if (due && moment.loaded) return { playing: true, held: false, offer: null };
  if (intro && !reducedMotion) return { playing: false, held: false, offer: null, ...(late ? { late } : {}) };
  if ((due || awaited) && !moment.loaded) return { playing: false, held: true, offer: "loading" };
  if (awaited) return { playing: false, held: true, offer: "making" };
  if (film.state === "pending") return { playing: false, held: waiting, offer: unseen && !waiting ? "play" : "making" };
  if (film.state === "ready") return { playing: false, held: false, offer: unseen ? "play" : null };
  const failed = film.state === "failed" || film.state === "stopped";
  if (failed && unseen) return { playing: false, held: false, offer: "play" };
  return { playing: false, held: false, offer: failed && moment.pictureReady && moment.canMake ? "again" : null };
}

/** Formats backlog lines as plain text for the reader's Copy log button. */
export function formatBacklogText(
  entries: ReadonlyArray<{ line: ReaderLine }>,
  lis: readonly RunLiView[],
  protagonist: string,
  labels: { aftermath: string; yourThought: string; thinking: string },
): string {
  return entries
    .map(({ line }) => {
      if (line.kind === "aftermath") return labels.aftermath;
      const text = line.segment.text;
      const voice = voiceOf(line.segment, lis, protagonist);
      const thought = voice.kind !== "narration" && voice.thought;
      if (voice.kind === "li") {
        return thought ? `${voice.li.name} (${labels.thinking}): ${text}` : `${voice.li.name}: ${text}`;
      }
      if (voice.kind === "protagonist") {
        return `${thought ? labels.yourThought : protagonist}: ${text}`;
      }
      if (voice.kind === "other") return `${voice.name}: ${text}`;
      return text;
    })
    .filter(Boolean)
    .join("\n\n");
}
