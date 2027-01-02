// Otome Hearth: story CGs: painted onto the beat that holds them, unlocked once seen
// A beat on a `cg` node may carry a brief (beat.cg: the segment it opens on, an English brief, the names of at most 3
// people in the frame). Once the beat is written (the lookahead's included, so it is ready when the reader gets there),
// its CG is painted in the background (beat.cg.art), unless Ask before painting is on or the player reviews image
// prompts; then it waits for the tap, as a failed or stopped one does. Serving the beat paints it when it has no record
// yet. A beat an Ease off or a Rewrite drops lets its CG go: a paint still waiting stops, a painted one is deleted. The
// prompt is the brief plus each person's identity and outfit lines, the rating and an adult tag for every
// person, sent as the prompt override, with each person's worn outfit as their reference (at most 4; cgSubjects). A brief
// that set `explicit` is painted explicit only while Heat and the rating are both Explicit at the paid call, and then
// without the outfit lines (S/prompts.ts cgPrompt). #2923: such a CG paints on the Explicit pictures connection while one
// is chosen (S/art/image-client.ts sceneKind); every other CG on the Scene art connection.
// #3154: Paint this scene. In a scene with no key image the player can ask for one on the line they are reading
// (paintCgNow's `line`): its people are whoever is there by then, its prompt is written from the lines up to it, it is
// explicit only from the lines the writer marked as the planned sex on, and the Album gets it once it is painted.
// The paint belongs to the beat as it was written (`written.at`): a rewrite while it paints gets nothing, and the
// image is deleted again. The album gains a CG only through POST .../art/cg/seen, once the CG is ready and the beat has
// been read to the segment it opens on; a second report changes nothing. A beat eased off before the CG's segment never
// shows it, so it is not painted (a paint still waiting in the lane stops). The beat writer calls queueScenePaints with
// a beat once it is written, and startBeatCg (OtomeArt.prepareSceneCg) once it is served, awaiting only the CG's
// record so the reader's first art read sees it pending or waiting; the first to write the record paints (startPaint).
// #3169: the key image of an animated scene (ChapterNode.animated) is the picture its film starts from (S/art/film.ts):
// painted in the video style when the player set one, and explicit only while the film may be too. The film's record
// (beat.cg.film) is written with the picture's and follows a paint's rules: it waits for the same tap, a picture that is
// not painted leaves it `stopped` or waiting, and it is made as soon as the picture is ready, after the picture's own
// paint has ended, in its video connection's lane. A repaint by hand makes a new film from the new picture; the old one
// stays until then. A scene in a chapter already read gets no film of its own, and neither does a picture with a child
// friend in it. A rewrite or an ease-off before its line stops the film and removes its file.
// #3218: where the video model takes them, the clip also gets a picture of each person in the frame, and, unless End
// picture is off, its last frame: painted (endPicture) once the film's prompt says what it shows and before the clip is
// paid for, by the key image's own rules. It is no picture of the story: a file beside the films, kept on the beat
// (beat.cg.filmEnd) for a retry, and gone once the film is made or let go of.
import { createHash } from "node:crypto";
import { z } from "zod";
import { forgeSubjectReference } from "@forge-kit/image-avatar-references.mjs";
import type {
  AlbumCg,
  Beat,
  BeatView,
  CgFilm,
  CgLine,
  Chapter,
  CgWrittenPrompt,
  FilmWrittenPrompt,
  CharacterCaption,
  Cutout,
  LiId,
  Paint,
  Player,
  Segment,
  Unit,
  World,
} from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { generateJson, providerReason, resolveConnectionId } from "../generation.js";
import { isEngineArt } from "../../../../../client/src/features/otome-forge/shared/engine-art.js";
import { sameName } from "../../../../../client/src/features/otome-forge/shared/faces.js";
import {
  endPictureOn,
  explicitCgAllowed,
  explicitFilmAllowed,
  explicitMarkAllowed,
  videosOn,
} from "../../../../../client/src/features/otome-forge/shared/content.js";
import { samePlace } from "../../../../../client/src/features/otome-forge/shared/places.js";
import {
  buildTimeline,
  cgOpens,
  cgLineAt,
  confrontationBeat,
  type ReaderLine,
  type Timeline,
} from "../../../../../client/src/features/otome-forge/lib/reader-state.js";
import { OtomeForgeError, notFound, runNotFound, conflict, busy, noConnection, noJobConnection } from "../http.js";
import { beatId, runDocTarget, stateId } from "../ids.js";
import { STATE_LIMITS, keepNewest, normalizeState, readRun, type RunDocuments } from "../schemas/state.js";
import { animatedScene } from "../schemas/story-arc.js";
import { normalizeBeat } from "../schemas/story.js";
import type { OtomeStore } from "../store.js";
import { withPersonaImageAppearance } from "../setup/cast.js";
import { arcCovering, listArcs } from "../story/arc.js";
import { readBeat, readChapter } from "../story/canon.js";
import { confrontationMainline, toConfrontationView } from "../story/confrontation.js";
import { beatLooks, dressRun } from "../story/scene-looks.js";
import { namesPerson } from "../story/side-cast.js";
import {
  GALLERY_REF_PREFIX,
  imageConnectionFor,
  sceneKind,
  worldStyle,
  type ImageSubject,
  type PromptWriterGuide,
  type StyleProfile,
} from "./image-client.js";
import { cutoutsFor, queueCutouts, type CutoutDeps } from "./cutout.js";
import {
  type ClipPictures,
  describeVideos,
  digest,
  FILM_SERVICE,
  filmConnection,
  makeClip,
  readEndPicture,
  removeFilm,
  saveEndPicture,
  startFilm,
  stopFilm,
  writeFilmPrompt,
} from "./film.js";
import {
  imagesOf,
  paintRecord,
  paintView,
  releaseReplacedImage,
  repainting,
  startPaint,
  tapPaint,
  updateIfChanged,
  withKeptPicture,
  type ArtDeps,
  type PaintCheck,
  type PaintOwner,
} from "./paint.js";
import { paintBeatPlaces, type PaintOptions } from "./places.js";
import {
  CG_PEOPLE_MAX,
  imageNames,
  type CaptionedPrompt,
  type CgInput,
  type CgPerson,
  type ImagePrompt,
  SCENE_SIZE,
  cgPrompt,
  cgWriterMessages,
  childNames,
  childrenAdded,
  childrenNamed,
  childTag,
  childWorld,
  effectiveImageRating,
  pictureWorld,
  withCaptionLines,
} from "../prompts.js";
import { coreOf, fold, mentionsPerson, nameWords } from "../names.js";

type BeatCg = NonNullable<Beat["cg"]>;

/** The paint of the CG of beat `key`/`i` as written at `writtenAt` (a rewrite is another paint). */
const ownerOf = (key: string, i: number, writtenAt: string): PaintOwner => `cg:${key}/${i}@${writtenAt}`;
/** #3169: the film made from it. */
const filmOwner = ({ key, i, written }: Pick<Beat, "key" | "i" | "written">): PaintOwner =>
  `film:${key}/${i}@${written.at}`;
/** The album entry's key. */
export const albumKey = (key: string, i: number) => `${key}/${i}`;

const noCg = () => new OtomeForgeError(404, "This beat has no key image.", "not-found");
const sceneChanged = () => conflict("This scene changed. Open it again.");

/**
 * The beat's CG as the client should see it: a pending paint this process is not painting reads as stopped, and so does
 * a pending film (#3169), whose written prompt and (#3218) end picture stay here.
 */
export function cgView(runId: string, beat: Pick<Beat, "key" | "i" | "cg" | "written">): BeatCg | null {
  if (!beat.cg) return null;
  const { filmPrompt: _written, filmEnd: _end, ...cg } = beat.cg;
  const art = paintView(runId, ownerOf(beat.key, beat.i, beat.written.at), cg.art);
  const film = paintView(runId, filmOwner(beat), cg.film);
  return { ...cg, ...(art ? { art } : {}), ...(film ? { film } : {}) };
}

/** Eased off before its key image's line, which nobody will see. */
const cutBefore = (beat: Pick<Beat, "easedOff" | "cg">) => !!beat.easedOff && beat.easedOff.at < (beat.cg?.at ?? 0);

/** True while `beat` is still the one written at `writtenAt` and its CG paint is the one marked pending at `at`. */
const paintsFor = (beat: Beat | null, writtenAt: string, at?: string) =>
  !!beat?.cg &&
  beat.written.at === writtenAt &&
  (at === undefined || (beat.cg.art?.state === "pending" && beat.cg.art.at === at));

/**
 * Applies `change` to the stored beat's CG while the beat is still the one written at `writtenAt`; a change that
 * returns null writes nothing. Resolves the beat as it stands, or null when it is gone or was rewritten.
 */
async function updateCg(
  deps: ArtDeps,
  runId: string,
  beat: Pick<Beat, "key" | "i">,
  writtenAt: string,
  change: (cg: BeatCg) => BeatCg | null,
): Promise<{ beat: Beat; changed: boolean } | null> {
  let stale = false;
  const result = await updateIfChanged(
    deps.store,
    runDocTarget("beat", beatId(runId, beat.key, beat.i)),
    normalizeBeat,
    (current) => {
      stale = !paintsFor(current, writtenAt);
      const next = stale ? null : change(current!.cg!);
      return next ? { ...current!, cg: next } : undefined;
    },
  );
  return result?.value && !stale ? { beat: result.value, changed: result.changed } : null;
}

// Who is in the frame

/** Whom a cast entry names: a love interest, the protagonist, or someone only named (`ambiguous`: by several). */
export type CastMember = { li: Unit } | { player: true } | { name: string; ambiguous?: true };

/** Words a writer calls the protagonist by instead of her name. */
const PROTAGONIST_WORDS = new Set([
  "you",
  "yourself",
  "protagonist",
  "the protagonist",
  "heroine",
  "the heroine",
  "player",
  "the player",
  "mc",
  "main character",
  "the main character",
]);
/** Titles that never name someone of this subject pronoun ("Mrs. Ren" is not Kai Ren, who is "he"). */
const TITLES_NOT_FOR: Partial<Record<string, ReadonlySet<string>>> = {
  he: new Set("mrs ms miss lady dame mistress princess queen".split(" ")),
  she: new Set("mr lord sir master prince king".split(" ")),
};

const within = (words: readonly string[], of: readonly string[]) => words.every((word) => of.includes(word));
/** Running text's words, split on anything that is not a letter or digit, so "Kai's hand" says Kai. */
const textWords = (text: string) =>
  fold(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/**
 * Whom each entry of a cast names, in order, each person once. By id (`<id>` or `li:<id>`), a word for the protagonist
 * ("you", "the heroine"), or a name: an exact match of the core words (no titles, articles, honorifics or accents)
 * wins over a partial one (every core word is a word of the stored name, or the stored core is among the entry's
 * words; whole words only, so "Ann" never names Anna). A title of the other gender is someone else ("Mrs. Ren" is not
 * Kai Ren), and an entry with no letters ("???") names nobody known. Ids, role words and exact names are settled
 * first, so the cast's order never decides whom a partial name means. Someone already in the frame answers again only
 * to their exact core or their own words ("Ren" beside Kai Ren is him again). Several left: those `present` (the
 * node's love interest ids) and the protagonist; one love interest and the protagonist sharing a name are him first,
 * then her. Still several: only named, and `ambiguous`.
 */
export function resolveCast(
  cast: readonly string[],
  units: readonly Unit[],
  player: Player,
  present?: readonly string[],
): CastMember[] {
  const people = [
    ...units.map((unit) => ({ unit, name: unit.name, pronoun: unit.pronouns?.subject })),
    { unit: null, name: player.name, pronoun: player.pronouns?.subject },
  ]
    .map((person) => ({
      ...person,
      words: nameWords(person.name),
      notFor: TITLES_NOT_FOR[fold(person.pronoun ?? "").trim()],
    }))
    .map((person) => ({ ...person, core: coreOf(person.words) }))
    .filter((person) => person.words.length);
  const entries = cast.flatMap((entry, at) => {
    const text = entry.trim();
    if (!text) return [];
    const id = text.toLowerCase().replace(/^li:/u, "");
    const words = nameWords(text);
    // A love interest by id, the protagonist by a role word (null), else undefined: matched by name.
    const direct =
      units.find((unit) => unit.id.toLowerCase() === id) ?? (PROTAGONIST_WORDS.has(words.join(" ")) ? null : undefined);
    const core = coreOf(words);
    const matches =
      direct !== undefined || !words.length
        ? []
        : people.flatMap((person) => {
            if (words.some((word) => person.notFor?.has(word) && !person.words.includes(word))) return [];
            const exact = core.join(" ") === person.core.join(" ");
            return exact || within(core, person.words) || within(person.core, words) ? [{ ...person, exact }] : [];
          });
    return [{ at, text, words, direct, matches }];
  });
  type Entry = (typeof entries)[number];
  const firm = (entry: Entry) => entry.direct !== undefined || entry.matches.some((match) => match.exact);
  // Each entry's member (or none), in cast order. Who is in the frame already: a love interest, null for the
  // protagonist, or the words of someone only named.
  const slots: CastMember[][] = cast.map(() => []);
  const taken = new Set<Unit | null | string>();
  for (const { at, text, words, direct, matches } of [
    ...entries.filter(firm),
    ...entries.filter((entry) => !firm(entry)),
  ]) {
    const slot = slots[at]!;
    const add = (unit: Unit | null) => {
      if (taken.has(unit)) return;
      taken.add(unit);
      slot.push(unit ? { li: unit } : { player: true });
    };
    const named = (ambiguous?: true) => {
      const key = words.join(" ") || fold(text);
      if (taken.has(key)) return;
      taken.add(key);
      slot.push({ name: text, ...(ambiguous ? { ambiguous } : {}) });
    };
    if (direct !== undefined) {
      add(direct);
      continue;
    }
    const exact = matches.filter((match) => match.exact);
    let best = exact.length ? exact : matches;
    // The protagonist's own name that a love interest of this node starts with ("Kai" for her and Kai Ren): both
    // stay, so the namesake rule below gives him first, then her (#2148).
    const nodeLis = present
      ? matches.filter((match) => !match.exact && match.unit && present.includes(match.unit.id))
      : [];
    if (exact.length && exact.every((match) => !match.unit) && nodeLis.length) best = [...exact, ...nodeLis];
    let fresh = best.filter((match) => !taken.has(match.unit));
    if (!fresh.length) {
      // Only people already in the frame: them again, or someone else who shares a word of their name.
      if (!best.some((match) => match.exact || within(words, match.words))) named();
      continue;
    }
    if (fresh.length > 1 && present) {
      const near = fresh.filter((match) => !match.unit || present.includes(match.unit.id));
      if (near.length) fresh = near;
    }
    const namesake = fresh.length === 2 && fresh.some((match) => !match.unit);
    if (fresh.length === 1 || namesake) add(fresh.find((match) => match.unit)?.unit ?? null);
    else named(true);
  }
  return slots.flat();
}

/**
 * A key image whose cast names nobody: the love interests of its node (one or two) whose name the brief says, and the
 * protagonist when it says "you", "your", "protagonist", "heroine" or her name, or someone's own pronoun no one else
 * here uses. Nobody pointed at is nobody: a picture of a letter stays empty.
 */
function briefCast(brief: string, units: readonly Unit[], player: Player, present: readonly string[]): CastMember[] {
  const lis = present.flatMap((id) => units.filter((unit) => unit.id === id));
  if (lis.length < 1 || lis.length > 2) return [];
  const said = new Set(textWords(brief));
  const forms = (pronouns: Partial<Unit["pronouns"]> | undefined) =>
    [pronouns?.subject, pronouns?.object, pronouns?.possessive].flatMap((form) => textWords(form ?? ""));
  const people = [
    ...lis.map((unit) => ({
      member: { li: unit } as CastMember,
      words: coreOf(textWords(unit.name)),
      pronouns: forms(unit.pronouns),
    })),
    {
      member: { player: true } as CastMember,
      words: [...coreOf(textWords(player.name)), "you", "your", "protagonist", "heroine"],
      pronouns: forms(player.pronouns),
    },
  ];
  const unshared = (form: string) => people.filter((person) => person.pronouns.includes(form)).length === 1;
  return people
    .filter(
      (person) =>
        person.words.some((word) => said.has(word)) || person.pronouns.some((form) => said.has(form) && unshared(form)),
    )
    .map((person) => person.member);
}

export interface CgSubject {
  person: CgPerson;
  /** Whose likeness the reference keeps; none for someone the story only names. */
  image?: ImageSubject;
  /** Whose documents keep their pictures and cut-outs: a love interest's id, or "player". */
  owner?: LiId | "player";
  /**
   * The picture of the outfit they wear in the picture, as painted (the look put on with Wear, else their painted base
   * look); its cut-out is what is sent. None while that look has no picture, or while an Engine sprite or avatar stands
   * in for it.
   */
  outfit?: string;
  /** Who they are when their outfit cannot be sent: their card or persona, whose avatar then stands in. */
  likeness?: { cardId?: string; personaId?: string; who: string };
  /** Only named, by a name several people share (resolveCast). */
  ambiguous?: true;
}

/**
 * The CG's people, in the brief's order: a love interest, the protagonist, or someone only named (at most
 * CG_PEOPLE_MAX), each matched by resolveCast. A story key image (`scene`) whose cast names nobody takes them from its
 * brief (briefCast). Story CGs, date keepsakes, Wish art, banner art and tarot cards all draw their people from here.
 * Each person is ONE reference, the outfit they wear, cut out of its backdrop, so the
 * picture shows them in the clothes the prompt names and brings no background (`outfitPictured`). Only while that
 * outfit has no picture or no cut-out do they send their card or persona avatar instead (never a card's full-body
 * sprite, whose clothes would contradict the outfit), and the prompt dresses them in words. This reads the cut-outs
 * as saved; a paint and its prompt review go through outfitCutouts, which cuts what is missing and checks each picture
 * loads. One picture each: two full-body pictures of one person made the model merge bodies and
 * draw extra limbs.
 */
export function cgSubjects(
  cast: readonly string[],
  units: readonly Unit[],
  player: Player,
  scene?: { present: readonly string[]; brief: string },
): CgSubject[] {
  const cutoutsOf = (owner: CgSubject["owner"]) =>
    owner === "player" ? player.cutouts : units.find((unit) => unit.id === owner)?.cutouts;
  return castSubjects(cast, units, player, scene).map((subject) =>
    dressedIn(subject, readyCutout(cutoutsOf(subject.owner), subject.outfit)),
  );
}

/**
 * Whom a subject's reference shows: their outfit's cut-out when there is one to send, else their card or persona
 * avatar (outfit in words). With neither, the uncut outfit, so they are still drawn as themselves (#2145).
 */
function dressedIn(subject: CgSubject, cutout: string | undefined): CgSubject {
  if (!subject.likeness) return subject;
  const { cardId, personaId, who } = subject.likeness;
  const { outfitPictured: _pictured, ...person } = subject.person;
  if (cutout) {
    return {
      ...subject,
      person: { ...person, outfitPictured: true },
      image: { kind: "character", avatarPath: cutout, who },
    };
  }
  if (cardId || personaId) {
    const avatar = {
      kind: "character" as const,
      ...(cardId ? { cardId } : { personaId }),
      avatarOnly: true as const,
      who,
    };
    return { ...subject, person, image: avatar };
  }
  if (!subject.outfit) return { ...subject, person, image: { kind: "character", who } };
  return {
    ...subject,
    person: { ...person, outfitPictured: true },
    image: { kind: "character", avatarPath: subject.outfit, who },
  };
}

/** Whether the kit can find a picture of this subject for sure (a card, a portrait or a look), or only maybe. */
const likenessOf = (image: ImageSubject): "sure" | "maybe" | "none" =>
  image.cardId || image.portrait || image.avatarPath ? "sure" : image.personaId || image.wornOutfit ? "maybe" : "none";

/**
 * The references a CG of these subjects sends (`units`, for generateBannerArt) and whom each one shows (`labels`, for
 * cgPrompt), from one list so the two always agree: one picture per person, as the kit sends them. Someone with
 * nothing to send is neither sent nor named, and a protagonist known only by a persona (whose avatar may be empty)
 * goes last, so a missing picture of her never moves anyone else's label.
 * ponytail: a file that fails to load (a deleted card image) still shifts the labels after it; the kit logs it. The
 * upgrade path is the kit returning which references it sent.
 */
export function cgReferences(subjects: readonly CgSubject[]): { units: ImageSubject[]; labels: string[] } {
  // Named as cgPrompt's look lines name them: first names, whole names where two share one.
  const names = new Map(
    imageNames(subjects.map((subject) => subject.person.name)).map((name, index) => [subjects[index], name] as const),
  );
  const first = (subject: CgSubject) => names.get(subject) || subject.person.name;
  const shown = subjects.filter((subject) => subject.image && likenessOf(subject.image) !== "none");
  const ordered = [...shown].sort(
    (a, b) => Number(likenessOf(a.image!) === "maybe") - Number(likenessOf(b.image!) === "maybe"),
  );
  return { units: ordered.map((subject) => subject.image!), labels: ordered.map(first) };
}

/**
 * #3218: the pictures cgReferences picks, loaded, each with the name the prompts call that person by. One that cannot be
 * loaded is left out.
 */
async function loadedReferences(
  deps: ArtDeps,
  label: string,
  subjects: readonly CgSubject[],
): Promise<Array<{ name: string; image: string }>> {
  const { units, labels } = cgReferences(subjects);
  const images = await Promise.all(units.map((unit) => forgeSubjectReference(imagesOf(deps), unit).catch(() => null)));
  return labels.flatMap((name, index) => {
    const image = images[index];
    if (!image) deps.runtime.logger.warn("[otome-forge] %s: no picture of %s to send, left out", label, name);
    return image ? [{ name, image }] : [];
  });
}

/** Logs, at a paid paint, each person the brief names whom no love interest or the protagonist answers to. */
export function warnUnmatched(
  logger: Pick<ArtDeps["runtime"]["logger"], "warn">,
  label: string,
  subjects: readonly CgSubject[],
): void {
  for (const { image, ambiguous, person } of subjects) {
    if (image) continue;
    logger.warn(
      ambiguous
        ? '[otome-forge] %s: "%s" could be more than one person; painted without a reference'
        : '[otome-forge] %s: "%s" is no love interest or protagonist; painted without a reference',
      label,
      person.name,
    );
  }
}

/**
 * The picture of the outfit someone wears: the worn look's, else (no look worn) their base look when Otome painted it.
 * An Engine sprite or avatar standing in for the base look (art/engine-art.ts) shows other clothes, so it is none.
 */
function outfitPicture(worn: { url?: string } | undefined, portrait: string | undefined): string | undefined {
  if (worn) return worn.url || undefined;
  return portrait && !isEngineArt(portrait) ? portrait : undefined;
}

/** The outfit picture's cut-out, ready (art/cutout.ts): an uncut look would send its chroma backdrop along. */
const readyCutout = (cutouts: Record<string, Cutout> | undefined, url: string | undefined) => {
  const record = url ? cutouts?.[url] : undefined;
  return record?.state === "ready" && record.url ? record.url : undefined;
};

/** What outfitCutouts needs: the cut-outs' documents and client, and the image client to check a picture loads. */
export type OutfitDeps = CutoutDeps &
  Pick<ArtDeps, "runtime" | "images"> & { store: Pick<OtomeStore, "readDoc" | "updateDoc"> };

/** Whose document keeps a picture's cut-out (art/cutout.ts): a love interest's id, or "player". */
export type CutoutOwner = LiId | "player";

/**
 * The cut-outs of these pictures, each kept by its owner, for a paint and its prompt review: it cuts each one with no
 * cut-out yet (free, art/cutout.ts) and waits for those cut-outs alone, then answers a picture's cut-out only when its
 * file loads. A cut that failed, or a cut-out whose file is gone, answers nothing, and the caller sends what it would
 * have without one. Scene art (outfitCutouts), a likeness (cutLikeness), the pair portrait and the Photo Shoot share it.
 */
export async function loadedCutouts(
  deps: OutfitDeps,
  runId: string,
  wanted: ReadonlyArray<{ owner: CutoutOwner; url: string }>,
): Promise<(owner: CutoutOwner, url: string) => string | undefined> {
  const loaded = new Map<string, string>();
  const cutoutOf = (owner: CutoutOwner, url: string) => loaded.get(`${owner}|${url}`);
  const byOwner = new Map<CutoutOwner, string[]>();
  for (const { owner, url } of wanted) byOwner.set(owner, [...(byOwner.get(owner) ?? []), url]);
  if (!byOwner.size) return cutoutOf;
  const ownerDoc = (run: RunDocuments, owner: CutoutOwner) =>
    owner === "player"
      ? { id: "player", cutouts: run.player.cutouts ?? {} }
      : [...run.units, ...(run.friends ?? [])].find((unit) => unit.id === owner);
  const run = await readRun(deps.store, runId);
  if (!run) return cutoutOf;
  // A cut-out already saved, failed or on its way is not cut again (queueCutouts claims each in its document).
  for (const [owner, urls] of byOwner) {
    const doc = ownerDoc(run, owner);
    if (doc) await queueCutouts(deps, runId, doc as Pick<Unit, "id" | "cutouts">, urls);
  }
  await Promise.all([...byOwner].map(([owner, urls]) => cutoutsFor(runId, owner, urls)));
  const fresh = (await readRun(deps.store, runId)) ?? run;
  const images = imagesOf(deps as ArtDeps);
  await Promise.all(
    wanted.map(async ({ owner, url }) => {
      const cutout = readyCutout(ownerDoc(fresh, owner)?.cutouts, url);
      // A ready record whose file is gone (deleted, unreadable) is no picture to send.
      if (cutout && (await images.cardAvatarImage(cutout).catch(() => null))) loaded.set(`${owner}|${url}`, cutout);
    }),
  );
  return cutoutOf;
}

/**
 * The likeness of someone painted alone (a repaint, a new look, a wardrobe banner's art, a sticker, a kitten or a
 * figurine): their own look goes cut out of its backdrop (loadedCutouts), or as painted when it cannot be cut. Nothing
 * is cut while their card's or persona's picture loads, which the kit sends instead of the look. For the paid call
 * only: a prompt review sends no picture.
 */
export async function cutLikeness(
  deps: OutfitDeps,
  runId: string,
  owner: CutoutOwner,
  image: ImageSubject,
): Promise<ImageSubject> {
  const { portrait, ...card } = image;
  if (!portrait || isEngineArt(portrait)) return image;
  if (await forgeSubjectReference(imagesOf(deps as ArtDeps), card)) return image;
  const cutoutOf = await loadedCutouts(deps, runId, [{ owner, url: portrait }]);
  return { ...image, portrait: cutoutOf(owner, portrait) ?? portrait };
}

/**
 * A paint's and its prompt review's people, with their outfits cut out (loadedCutouts): each person's cut-out when its
 * file loads. One that failed, or whose file is gone, leaves them on their avatar and the outfit line (dressedIn).
 */
export async function outfitCutouts(deps: OutfitDeps, runId: string, subjects: CgSubject[]): Promise<CgSubject[]> {
  const wanted = subjects.flatMap(({ owner, outfit, likeness }) =>
    owner && outfit && likeness ? [{ owner, url: outfit }] : [],
  );
  if (!wanted.length) return subjects;
  const cutoutOf = await loadedCutouts(deps, runId, wanted);
  return subjects.map((subject) =>
    subject.owner && subject.likeness
      ? dressedIn(subject, subject.outfit ? cutoutOf(subject.owner, subject.outfit) : undefined)
      : subject,
  );
}

/** The CG's people as the brief names them, each with their likeness and the look they wear. */
function castSubjects(
  cast: readonly string[],
  units: readonly Unit[],
  player: Player,
  scene?: { present: readonly string[]; brief: string },
): CgSubject[] {
  const resolved = resolveCast(cast, units, player, scene?.present);
  const members = resolved.length || !scene ? resolved : briefCast(scene.brief, units, player, scene.present);
  return members.slice(0, CG_PEOPLE_MAX).map((member): CgSubject => {
    if ("li" in member) {
      const unit = member.li;
      // The look worn now dresses them in the CG: its outfit line in the prompt, its picture as their reference.
      const worn = unit.wornOutfit ? unit.outfits.find((outfit) => outfit.id === unit.wornOutfit) : undefined;
      const outfit = outfitPicture(worn, unit.portrait);
      // #2646: an alternate form with keepLikeness === false uses its own description as identityLine (so explicit CGs
      // keep its anatomy when clothing is stripped) and omits base identity and card/portrait references.
      const keepLikeness = worn?.keepLikeness !== false;
      const child = childTag(unit);
      return {
        person: {
          name: unit.name,
          // #2458: a friend's look is in their friend bible, as a love interest's is in his.
          identityLine: keepLikeness
            ? unit.identityLine || (unit.bible ?? unit.friend)?.look.identityLine || ""
            : worn!.outfitLine,
          outfitLine: keepLikeness
            ? worn?.outfitLine || unit.outfitLine || (unit.bible ?? unit.friend)?.look.outfitLine || ""
            : "",
          presentation: (unit.bible ?? unit.friend)?.look.presentation ?? "person",
          ...(child ? { child } : {}),
        },
        image: {
          kind: "character",
          ...(keepLikeness && unit.cardId ? { cardId: unit.cardId } : {}),
          ...(keepLikeness && unit.portrait ? { portrait: unit.portrait } : {}),
          outfits: unit.outfits,
          ...(worn ? { wornOutfit: worn.id } : {}),
          who: unit.name,
        },
        owner: unit.id,
        ...(outfit ? { outfit } : {}),
        likeness: { ...(keepLikeness && unit.cardId ? { cardId: unit.cardId } : {}), who: unit.name },
      };
    }
    if ("player" in member) {
      const worn = player.wornOutfit ? player.outfits.find((outfit) => outfit.id === player.wornOutfit) : undefined;
      const outfit = outfitPicture(worn, player.portrait);
      const name = player.name || "Protagonist";
      return {
        person: {
          name,
          ...player.look,
          ...(worn?.outfitLine ? { outfitLine: worn.outfitLine } : {}),
        },
        image: {
          kind: "character",
          personaId: player.personaId,
          ...(player.portrait ? { portrait: player.portrait } : {}),
          outfits: player.outfits,
          ...(worn ? { wornOutfit: worn.id } : {}),
          who: name,
        },
        owner: "player",
        ...(outfit ? { outfit } : {}),
        likeness: { ...(player.personaId ? { personaId: player.personaId } : {}), who: name },
      };
    }
    return {
      person: { name: member.name, identityLine: "", outfitLine: "", presentation: "person" },
      ...(member.ambiguous ? { ambiguous: true as const } : {}),
    };
  });
}

// #3154: a picture the player asks for

/** Where a line is, to compare it. */
const lineId = (line: CgLine | null) =>
  line ? [line.at, line.branch?.choice, line.branch?.option, line.branch?.step].join("|") : "";

/** True for the same line, read on the same picks. */
const sameRead = (one: CgLine, other: CgLine) =>
  lineId(one) === lineId(other) && JSON.stringify(one.picks ?? {}) === JSON.stringify(other.picks ?? {});

/**
 * The lines a read of the scene has reached at `line`, in the reader's own order; none when the scene has no such line.
 * The read's own picks lead there: a replay may have picked otherwise than the first read (choiceCanon).
 */
function readTo(beat: Beat, line: CgLine, protagonist: string): Timeline {
  const { choice, option } = line.branch ?? {};
  const game = toConfrontationView(beat);
  const view: BeatView = game ? confrontationBeat(game) : beat;
  const picks = { ...view.choiceCanon, ...line.picks, ...(choice && option ? { [choice]: option } : {}) };
  const timeline = buildTimeline({ ...view, choiceCanon: picks }, picks, protagonist);
  return { ...timeline, lines: timeline.lines.slice(0, cgOpens(timeline, line) + 1) };
}

/**
 * The lines a key image's prompt is written from, and the one it opens on: the whole scene for one the scene writer
 * marked, and the lines read by then for one the player asked for.
 */
function sceneOf(beat: Beat, protagonist: string): { lines: Segment[]; at: number } {
  if (!beat.cg?.asked) return { lines: beat.segments, at: beat.cg?.at ?? 0 };
  const lines = readTo(beat, beat.cg, protagonist).lines.map((line) => line.segment);
  return { lines, at: lines.length - 1 };
}

/**
 * Who is there at the last of `lines`, newest speaker first: a love interest or friend from their first line until they
 * leave (Segment.exits), anyone else until the scene moves to another place, and whoever of the scene's cast the last
 * line names. The protagonist is there too, except in his side of a moment before she speaks.
 */
function castAt(
  lines: ReadonlyArray<Pick<ReaderLine, "segment">>,
  run: RunDocuments,
  chapter: Chapter,
  i: number,
): string[] {
  const known = drawable(run);
  const unitOf = (name: string) => known.find((unit) => sameName(name, unit.name));
  let here: string[] = [];
  let place = "";
  let leaving: readonly LiId[] = [];
  const leave = (ids: readonly LiId[]) => (here = here.filter((name) => !ids.includes(unitOf(name)?.id ?? "")));
  for (const { segment } of lines) {
    leave(leaving);
    if (segment.place && !samePlace(segment.place, place)) {
      here = here.filter((name) => unitOf(name) || sameName(name, run.player.name));
      place = segment.place;
    }
    // A line's own speaker leaves after it.
    leave(segment.exits ?? []);
    leaving = segment.exits ?? [];
    const speaker = segment.speaker.trim();
    // "???" names nobody; "45" is a name.
    if (/[\p{L}\p{N}]/u.test(speaker)) here = [speaker, ...here.filter((name) => !sameName(name, speaker))];
  }
  const last = lines.at(-1)?.segment.text ?? "";
  const cast = chapter.nodes[i]?.cast ?? [];
  const named = known.filter((unit) => cast.includes(unit.id) && mentionsPerson(last, unit.name));
  const others = [...here, ...named.map((unit) => unit.name)].filter(
    (name, index, all) => !sameName(name, run.player.name) && all.findIndex((other) => sameName(other, name)) === index,
  );
  const her = !chapter.hisSide || here.some((name) => sameName(name, run.player.name));
  return her ? [...others.slice(0, CG_PEOPLE_MAX - 1), run.player.name || "you"] : others.slice(0, CG_PEOPLE_MAX);
}

/**
 * The key image a player asks for at `line`. Explicit only where the world allows it and the sex the plan called for is
 * already on the page in this place: from the first line the writer marked (Beat.sexAt), or in the ending of a
 * climax game whose plan reaches it (a Closer's only when it opened: its other endings are written free of it).
 */
function askedCg(run: RunDocuments, chapter: Chapter, beat: Beat, line: CgLine): BeatCg {
  const read = readTo(beat, line, run.player.name);
  const { lines } = read;
  const last = lines.at(-1);
  // Its address as this read has it, so picks the scene doesn't have are never stored.
  const at = cgLineAt(read, lines.length - 1);
  if (!last || !at) throw sceneChanged();
  let place = "";
  let sex = false;
  const marked = new Set(beat.sexAt?.map((mark) => lineId(mark)));
  for (const [index, { segment }] of lines.entries()) {
    if (segment.place && !samePlace(segment.place, place)) {
      place = segment.place;
      sex = false;
    }
    if (marked.has(lineId(cgLineAt(read, index)))) sex = true;
  }
  const game = beat.confrontation;
  const ending = game?.ending ? (game.endings[game.ending]?.length ?? 0) : 0;
  const reached = game
    ? chapter.nodes[beat.i]?.sex === true &&
      (game.kind !== "closer" || game.ending === "opened") &&
      last.main >= confrontationMainline(beat) - ending
    : sex;
  return {
    ...at,
    cast: castAt(lines, run, chapter, beat.i),
    ...(reached && explicitCgAllowed(run.world) ? { explicit: true as const } : {}),
    asked: true,
  };
}

/**
 * #3169: the key image of an animated scene whose writer left it out: on the line two thirds into the scene, with whoever
 * is there by then, as askedCg has one. Explicit only once the planned sex is on the shared path in that place.
 */
export function lateKeyImage(run: RunDocuments, chapter: Chapter, beat: Beat): BeatCg {
  const { segments, sexAt = [] } = beat;
  const at = Math.floor((segments.length * 2) / 3);
  const here = (index: number) => samePlace(segments[index]?.place ?? "", segments[at]?.place ?? "");
  const reached = sexAt.some((mark) => !mark.branch && mark.at <= at && here(mark.at));
  const lines = segments.slice(0, at + 1).map((segment) => ({ segment }));
  return {
    at,
    cast: castAt(lines, run, chapter, beat.i),
    ...(reached && explicitMarkAllowed(run.world, true) ? { explicit: true as const } : {}),
  };
}

/**
 * Marks the scene's key image where the player asked for one, before its prompt is written, and resolves the beat with
 * it. A scene that has one (painted, painting or marked by its writer) keeps it: a 409. One the player asked for that
 * painted nothing gives way, and keeps its written prompt when it is asked for on the same line again. `held`: the
 * caller holds the scene's paint, so one still stored as painting was cut short by a restart.
 */
async function askCg(deps: ArtDeps, runId: string, beat: Beat, line: CgLine, held = false): Promise<Beat> {
  const [run, chapter] = await Promise.all([readRun(deps.store, runId), readChapter(deps.store, runId, beat.key)]);
  if (!run) throw runNotFound();
  if (!chapter) throw notFound("beat");
  const cg = askedCg(run, chapter, beat, line);
  if (!(await cgPlan(deps, runId, run, { ...beat, cg })).connectionId) throw noConnection();
  let taken = false;
  const result = await updateIfChanged(
    deps.store,
    runDocTarget("beat", beatId(runId, beat.key, beat.i)),
    normalizeBeat,
    (current) => {
      const old = current?.cg;
      taken = !!old && (!old.asked || !!old.art?.url || (!held && cgView(runId, current!)?.art?.state === "pending"));
      if (!current || current.written.at !== beat.written.at || taken) return undefined;
      const same = !!old && sameRead(old, cg);
      return { ...current, cg: { ...cg, ...(same && old?.prompt ? { prompt: old.prompt } : {}) } };
    },
  );
  if (taken) throw conflict("This scene already has a picture.");
  if (!result?.value?.cg || result.value.written.at !== beat.written.at) throw sceneChanged();
  return result.value;
}

// The key image's prompt, written from the scene

const CaptionReplySchema = z.object({
  name: z.string(),
  prompt: z.string().nullish(),
  negativePrompt: z.string().nullish(),
  position: z.object({ x: z.number(), y: z.number() }).nullish(),
});
// A prompt of only spaces is no prompt: the one repair turn asks again.
const WrittenReplySchema = z.object({
  prompt: z.string().trim().min(1),
  characters: z.array(CaptionReplySchema).nullish(),
});

const NO_GUIDE: PromptWriterGuide = { illustration: null, captions: 0, instructions: "" };
const unit = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 100) / 100;

/** One line of the scene as the writer reads it: who says it (or thinks it), else narration. */
function sceneLine(segment: Segment): string {
  const speaker = segment.speaker.trim();
  return speaker ? `${speaker}${segment.thought ? " (thinking)" : ""}: ${segment.text.trim()}` : segment.text.trim();
}

/**
 * A story key image's prompt is written by a call of its own, on the Image prompts
 * connection (Messages' unless Settings → Connections picks one), from only its instructions, the people in the frame
 * and the scene with the moment marked: the Illustrator's Illustration mode and the image connection's Image prompting
 * instructions ride whole (cgWriterMessages). On NovelAI V4+ with two or more people it also writes each one's caption.
 * ponytail: written inside the paint's turn on the image connection (paintRecord), so other paints on that connection
 * wait for the text call too. The upgrade path is writing it before the paint takes its turn.
 */
async function writeCgPrompt(
  deps: ArtDeps,
  runId: string,
  world: World,
  scene: { lines: readonly string[]; at: number; explicit: boolean; children?: readonly string[] },
  people: readonly CgPerson[],
  style: StyleProfile,
  guide: PromptWriterGuide,
  debugMode: boolean,
): Promise<CgWrittenPrompt> {
  const captions = guide.captions > 0 && style.novelai === true && people.length >= 2;
  const connectionId = resolveConnectionId(world, "imagePrompts");
  if (!connectionId) throw noJobConnection("imagePrompts");
  const rating = effectiveImageRating({
    world: scene.children?.length ? childWorld(world) : pictureWorld(world, people),
    use: "cg",
    explicitScene: scene.explicit,
  });
  const { value } = await generateJson(deps, {
    runId,
    job: "imagePrompts",
    label: "cg-prompt",
    messages: cgWriterMessages({
      world,
      style,
      people,
      lines: scene.lines,
      at: scene.at,
      explicit: scene.explicit,
      ...(scene.children?.length ? { children: scene.children } : {}),
      illustration: guide.illustration,
      instructions: guide.instructions,
      captions,
    }),
    schema: WrittenReplySchema,
    maxTokens: 1200,
    debugMode,
    lane: "background",
    connectionId,
  });
  if (!captions) return { text: value.prompt.trim().slice(0, 4000), rating };
  // Each caption by the name cgPrompt gives that person; one the reply misses keeps its look alone.
  const names = imageNames(people.map((person) => person.name));
  const given = (value.characters ?? []).flatMap((entry): CharacterCaption[] => {
    const name = names.find((candidate) => candidate.toLowerCase() === entry.name.trim().toLowerCase());
    if (!name) return [];
    return [
      {
        name,
        prompt: (entry.prompt ?? "").trim().slice(0, 1200),
        ...(entry.negativePrompt?.trim() ? { negativePrompt: entry.negativePrompt.trim().slice(0, 600) } : {}),
        ...(entry.position ? { position: { x: unit(entry.position.x), y: unit(entry.position.y) } } : {}),
      },
    ];
  });
  const once = given.filter((entry, index) => given.findIndex((other) => other.name === entry.name) === index);
  return { text: value.prompt.trim().slice(0, 4000), captions: once, rating };
}

/** #2719: what writeTapPrompt wrote, by everything it was written from; the newest TAP_PROMPTS_MAX. */
const tapPrompts = new Map<string, CgWrittenPrompt>();
const TAP_PROMPTS_MAX = 50;

/**
 * #2719: a picture of people painted on a tap (a date's keepsake, a hangout's memento, a Photo Shoot photo) has its
 * prompt written as a story key image's is (writeCgPrompt), on the Image prompts connection and with the Scene art
 * connection's guide: the picture's brief is the scene, its last line the moment. On NovelAI V4+ each person gets
 * their own caption, negative and place. A review and the paint after it (or a Try again) take the one written first
 * while all it was written from stays the same, so what was reviewed is what is painted.
 * ponytail: kept in this process only; a restart between a review and its paint writes it again. The upgrade path is
 * keeping it on the picture's record, as a beat keeps its key image's.
 */
export async function writeTapPrompt(
  deps: ArtDeps,
  runId: string,
  world: World,
  lines: readonly string[],
  people: readonly CgPerson[],
  style: StyleProfile,
  debugMode: boolean,
  /** #3150: the child friends its brief names (S/prompts.ts childrenNamed). */
  children: readonly string[] = [],
): Promise<CgWrittenPrompt> {
  const connectionId = imageConnectionFor(world.images, "scene");
  const rating = effectiveImageRating({
    world: children.length ? childWorld(world) : pictureWorld(world, people),
    use: "cg",
  });
  // The writer's own connection and guide too (#2724): a change of either writes it again.
  const guide = (connectionId && (await imagesOf(deps).promptWriter?.(connectionId))) || NO_GUIDE;
  const writer = [resolveConnectionId(world, "imagePrompts"), guide.illustration, guide.instructions, guide.captions];
  const key = createHash("sha256")
    .update(JSON.stringify([runId, promptBasis(connectionId, style, people, children), writer, rating, lines]))
    .digest("hex");
  const kept = tapPrompts.get(key);
  if (kept) return kept;
  const scene = { lines, at: lines.length - 1, explicit: false, children };
  const written = await writeCgPrompt(deps, runId, world, scene, people, style, guide, debugMode);
  tapPrompts.set(key, written);
  if (tapPrompts.size > TAP_PROMPTS_MAX) tapPrompts.delete(tapPrompts.keys().next().value!);
  return written;
}

/**
 * What a written prompt was written for, besides its rating: the scene's image connection, the prompt's form (tags or
 * sentences, NovelAI) and each person's look. A change of any writes it again, so a prompt never paints an old look or
 * another connection's form. #3150: `children` it can show count too.
 */
function promptBasis(
  connectionId: string | null,
  style: StyleProfile,
  people: readonly CgPerson[],
  children: readonly string[] = [],
): string {
  const looks = people.map((person) =>
    [person.name, person.presentation, person.identityLine, person.outfitLine, ...(person.child ? [person.child] : [])]
      .map((part) => part.trim())
      .join("|"),
  );
  const key = [connectionId ?? "", style.tagged === true, style.novelai === true, ...looks, ...children].join("\n");
  return createHash("sha256").update(key).digest("hex").slice(0, 16);
}

/** Everyone a story key image can draw as themselves: the love interests and (#3150) her friends. */
export const drawable = (run: Pick<RunDocuments, "units" | "friends">) => [...run.units, ...(run.friends ?? [])];

/**
 * #3150: the child friends a story key image can show, by name (`children`): whoever its cast means, and whoever its
 * brief, the player's edit (`inEdit`) or the line it opens on names or gives the words to, since the picture may draw them though
 * its cast leaves them out. `added` are the ones its brief shows or who speak that line: they are in the picture, so it
 * draws them as themselves. One the line only talks about may not be, so nothing asks for a child there unless the
 * words that are sent name them (S/prompts.ts picturedChildren).
 */
function cgChildren(
  run: RunDocuments,
  beat: Beat,
  cast: readonly string[],
  present: readonly string[],
  inEdit: readonly string[],
): { children: string[]; added: string[] } {
  const names = childNames(run.friends);
  if (!names.length || !beat.cg) return { children: [], added: [] };
  const scene = sceneOf(beat, run.player.name);
  const line = scene.lines[scene.at];
  const brief = beat.cg.brief || line?.text || "";
  const drawn = castSubjects(cast, drawable(run), run.player, { present, brief }).map((subject) => subject.person.name);
  const added = names.filter(
    (name) =>
      !drawn.includes(name) && (namesPerson(line?.speaker ?? "", name) || mentionsPerson(beat.cg!.brief ?? "", name)),
  );
  const children = names.filter(
    (name) =>
      drawn.includes(name) || added.includes(name) || inEdit.includes(name) || mentionsPerson(line?.text ?? "", name),
  );
  return { children, added };
}

/**
 * What a story key image is painted as, read the same way by the start, the tap, the check before the paid call and the
 * build: its world (#3150: a childWorld when it can show a child friend), whose connection it uses (#2923) and which.
 * #3169: `animated`, a film is made from it; `explicit`, the scene marked it so, and the film may be explicit too.
 */
async function cgPlan(
  deps: Pick<ArtDeps, "store">,
  runId: string,
  run: RunDocuments,
  beat: Beat,
  inEdit: readonly string[] = [],
) {
  const chapter = await readChapter(deps.store, runId, beat.key);
  // The node's love interests settle a name several share, and stand in for a cast that names nobody.
  const present = chapter?.nodes[beat.i]?.cast ?? [];
  // One the player asked for is read from the scene again: a picture saved before "45" counted as a name lacks him.
  const cast =
    beat.cg?.asked && chapter
      ? castAt(readTo(beat, beat.cg, run.player.name).lines, run, chapter, beat.i)
      : (beat.cg?.cast ?? []);
  const { children, added } = cgChildren(run, beat, cast, present, inEdit);
  const world = children.length ? childWorld(run.world) : run.world;
  const animated =
    chapter?.nodes[beat.i]?.animated === true && !beat.cg?.asked && !children.length && videosOn(run.world);
  const explicit = beat.cg?.explicit === true && (!animated || explicitFilmAllowed(run.world));
  const kind = sceneKind(world, explicit);
  const connectionId = imageConnectionFor(run.world.images, kind);
  return { chapter, present, cast, children, added, world, animated, explicit, kind, connectionId };
}

/**
 * The frame of a beat's CG, for its own prompt and (#3169) its film's: how it is painted (cgPlan), the lines it is
 * written from with the one it opens on, and who is in it, each in the look this scene dresses them in (#2509,
 * S/story/scene-looks.ts), whose picture is their reference.
 */
async function frameOf(deps: ArtDeps, runId: string, beat: Beat, inEdit: readonly string[] = []) {
  const run = await readRun(deps.store, runId);
  if (!run) throw runNotFound();
  run.player = await withPersonaImageAppearance(deps.runtime, run.player);
  const cg = beat.cg;
  if (!cg) throw noCg();
  const plan = await cgPlan(deps, runId, run, beat, inEdit);
  const { chapter, present, cast, added } = plan;
  const { lines, at } = sceneOf(beat, run.player.name);
  const dressedRun = dressRun(run, chapter ? await beatLooks(deps.store, runId, chapter, beat.i) : null);
  const everyone = drawable({ units: dressedRun.units, friends: run.friends });
  // A cast that names nobody is taken from the brief, else from the line the key image opens on. #3150: a friend in it
  // is drawn as themselves too, so a child is known for one, and so is a child only the brief or the speaker names.
  const subjects = [
    ...cgSubjects(cast, everyone, dressedRun.player, {
      present,
      brief: cg.brief || lines[at]?.text || "",
    }),
    ...cgSubjects(added, everyone, dressedRun.player),
  ].slice(0, CG_PEOPLE_MAX);
  return { run, cg, plan, lines, at, subjects };
}

/** #3151: the child friends a written prompt draws: its writer read the whole scene, so another line may name one. */
function drawnChildren(run: RunDocuments, lines: readonly Segment[], written: CgWrittenPrompt | undefined): string[] {
  // In lowercase too, as tags are.
  const wrote = [written?.text ?? "", ...(written?.captions ?? []).map((caption) => caption.prompt)].join("\n");
  return childrenNamed(run.friends, ...lines.map(sceneLine)).filter((name) => mentionsPerson(wrote, name, true));
}

/**
 * How a frame is painted, for its key image and (#3218) its film's last frame alike: who is in it, their outfits cut out
 * (what is not cut yet is cut first, free), its style and its rating. `write` calls the prompt writer, for the line at
 * `at`, and `prompt` is what is sent from what it wrote; `basis` is what it wrote that for (promptBasis).
 */
async function paintingOf(
  deps: ArtDeps,
  runId: string,
  { run, cg, lines, plan, subjects: cast }: Awaited<ReturnType<typeof frameOf>>,
  debugMode: boolean,
) {
  // #3150: with a child in it the picture is safe for work, whatever the scene marked. #2923: an explicit one is on the
  // Explicit pictures connection, in its style and with its guide.
  const { children, world, animated, explicit, kind, connectionId } = plan;
  const subjects = await outfitCutouts(deps, runId, cast);
  const images = imagesOf(deps);
  const people = subjects.map((subject) => subject.person);
  const style = await worldStyle(images, run.world.images, kind, animated ? run.world.videos?.style?.trim() : "");
  const basis = promptBasis(connectionId, style, people, children);
  return {
    subjects,
    style,
    rating: effectiveImageRating({ world, use: "cg", explicitScene: explicit }),
    basis,
    async write(scene: readonly string[], at: number): Promise<CgWrittenPrompt> {
      const guide = (connectionId && (await images.promptWriter?.(connectionId))) || NO_GUIDE;
      const moment = { lines: scene, at, explicit, children };
      return { ...(await writeCgPrompt(deps, runId, run.world, moment, people, style, guide, debugMode)), basis };
    },
    prompt: (
      written: CgWrittenPrompt,
      references: Pick<CgInput, "references" | "earlier">,
      edited: Partial<ImagePrompt> = {},
    ): CaptionedPrompt =>
      cgPrompt(
        {
          brief: cg.brief ?? "",
          people,
          world: run.world,
          style,
          use: "cg",
          explicit,
          children: [...new Set([...children, ...drawnChildren(run, lines, written)])],
          friends: run.friends,
          ...references,
          written,
        },
        edited,
      ),
  };
}

/**
 * The CG prompt for the stored beat, and who is in it. Its written prompt is the one stored on the beat (the prompt
 * review wrote it, or the paint before) while it is still current, else it is written now and stored, so the review and
 * the paint after it show and paint the same one. `rewrite` (a Repaint's review) writes a new one in its place;
 * a Repaint without a review drops the stored one first (paintCgNow).
 */
async function buildCg(
  deps: ArtDeps,
  runId: string,
  beat: Beat,
  edited: Partial<ImagePrompt> = {},
  {
    debugMode = false,
    rewrite = false,
    inEdit = [],
  }: { debugMode?: boolean; rewrite?: boolean; inEdit?: readonly string[] } = {},
): Promise<
  CaptionedPrompt & {
    world: World;
    subjects: CgSubject[];
    /** #2923: the connection it was built for, by its style and guide, and whose it is (sceneKind). */
    connectionId: string | null;
    kind: "scene" | "explicit";
  }
> {
  const frame = await frameOf(deps, runId, beat, inEdit);
  const { run, cg, lines, at } = frame;
  const { children, explicit, kind, connectionId } = frame.plan;
  // Each person's outfit goes cut out for the paint and for the prompt review alike, so both name the same pictures.
  const painting = await paintingOf(deps, runId, frame, debugMode);
  const { subjects, rating, basis } = painting;
  // A prompt written under another rating (Heat or the image rating changed since) is written again, so a moment
  // written explicit is never painted from its words at a lower rating.
  const current = (prompt: BeatCg["prompt"]) =>
    prompt?.rating === rating && prompt.basis === basis ? prompt : undefined;
  let written = rewrite ? undefined : current(cg.prompt);
  if (!written) {
    const keep = await painting.write(lines.map(sceneLine), at);
    // The rating changed while it was written (#2537): built again, so the prompt, its tags and its
    // negatives are all the ones in force now. Each lap needs the player to change a setting, so it ends.
    const now = await readRun(deps.store, runId);
    const ratingNow =
      now &&
      effectiveImageRating({
        world: children.length ? childWorld(now.world) : now.world,
        use: "cg",
        explicitScene: explicit,
      });
    if (ratingNow && ratingNow !== rating) {
      return buildCg(deps, runId, beat, edited, { debugMode, rewrite, inEdit });
    }
    // A review and a paint that wrote at once both use the one stored first, so what was reviewed is what is painted;
    // a Repaint's review replaces the old one. #3154: a picture asked for on another line meanwhile keeps its own.
    const saved = await updateCg(deps, runId, beat, beat.written.at, (stored) =>
      !sameRead(stored, cg) || (!rewrite && current(stored.prompt)) ? null : { ...stored, prompt: keep },
    );
    const stored = saved?.beat.cg;
    written = (rewrite || !stored || !sameRead(stored, cg) ? undefined : current(stored.prompt)) ?? keep;
  }
  const prompt = painting.prompt(written, { references: cgReferences(subjects).labels }, edited);
  return { ...prompt, world: run.world, subjects, connectionId, kind };
}

/**
 * #3151: the child friends the player's edit of a CG's prompt adds (S/prompts.ts childrenAdded). Read once, at the tap:
 * the paint may write the prompt again for them. A prompt that cannot be built here fails again in the paint, which
 * records why, so until then every name in the edit counts.
 */
async function childrenInEdit(
  deps: ArtDeps,
  runId: string,
  run: RunDocuments,
  beat: Beat,
  edited: Partial<ImagePrompt> = {},
  debugMode = false,
): Promise<string[]> {
  if (!edited.prompt?.trim() || !childNames(run.friends).length) return [];
  const shown = await buildCg(deps, runId, beat, {}, { debugMode })
    .then(withCaptionLines)
    .catch(() => ({ prompt: "", negativePrompt: "" }));
  return childrenAdded(run.friends, edited, shown);
}

/** The prompt a CG's paint sends (the review dialog shows it), with `edited` text kept and made safe. */
export async function cgPromptFor(
  deps: ArtDeps,
  runId: string,
  key: string,
  i: number,
  edited: Partial<ImagePrompt> = {},
  debugMode = false,
  line?: CgLine,
): Promise<ImagePrompt> {
  let beat = await readBeat(deps.store, runId, key, i);
  if (!beat) throw notFound("beat");
  // #3154: the review of a picture asked for marks it first, so the prompt it writes is kept for the paint.
  if (line) beat = await askCg(deps, runId, beat, line);
  if (!beat.cg) throw noCg();
  // The review of a Repaint (a painted picture) writes the new prompt now, and the reviewed paint keeps it. On NovelAI
  // its people's captions show as "Name: …" lines, so what is reviewed is what is sent.
  return withCaptionLines(
    await buildCg(deps, runId, beat, edited, { debugMode, rewrite: beat.cg.art?.state === "ready" }),
  );
}

// Painting

/** Paints the CG of `beat` (stored, as written at beat.written.at), which the caller has marked pending at `at`. */
async function paintCg(
  deps: ArtDeps,
  runId: string,
  beat: Beat,
  at: string,
  connectionId: string,
  options: PaintOptions & { consent: boolean; edited?: Partial<ImagePrompt>; inEdit?: readonly string[] },
): Promise<Paint | null> {
  const { inEdit } = options;
  const writtenAt = beat.written.at;
  const images = imagesOf(deps);
  // #2923: whose connection the paid call went to, saved beside its failure.
  let tried: Paint["connection"];
  return paintRecord(deps, {
    connectionId,
    label: `cg ${albumKey(beat.key, beat.i)}`,
    active: options.active,
    async check(): Promise<PaintCheck> {
      const [current, run] = await Promise.all([
        readBeat(deps.store, runId, beat.key, beat.i),
        readRun(deps.store, runId),
      ]);
      if (!run || !paintsFor(current, writtenAt, at)) return "gone";
      // Eased off before its line: it can never be shown or unlocked, so nothing is paid for it.
      if (cutBefore(current!)) return "stopped";
      if ((await cgPlan(deps, runId, run, current!, inEdit)).connectionId !== connectionId) return "stopped";
      if (!options.consent && run.world.images.ask) return "waiting-consent";
      return "paint";
    },
    // The prompt is written before the paid call's check, so a rewrite, an ease-off, Ask or a new connection while
    // the writer works still stops the paint before it pays (paintRecord checks again).
    async prepare() {
      const stored = await readBeat(deps.store, runId, beat.key, beat.i);
      if (stored?.cg) await buildCg(deps, runId, stored, options.edited, { debugMode: options.debugMode, inEdit });
    },
    async paint() {
      // Built now, so the rating, the 18+ gate and everyone's looks are the ones in force at the paid call.
      // The beat as stored now: the prompt review may have written its prompt since this paint was queued.
      const stored = (await readBeat(deps.store, runId, beat.key, beat.i)) ?? beat;
      const built = await buildCg(deps, runId, stored, options.edited, { debugMode: options.debugMode, inEdit });
      // #2923: Settings → Images & videos changed after the check, so the prompt is in another connection's style: nothing paid.
      if (built.connectionId !== connectionId) return "stopped";
      tried = built.kind;
      warnUnmatched(deps.runtime.logger, `cg ${albumKey(beat.key, beat.i)}`, built.subjects);
      return images.generateBannerArt({
        connectionId,
        // The Engine matches the override as `avatar:<slug of the first person's first name>`.
        name: built.subjects[0]?.person.name.split(/\s+/)[0] || "Scene",
        units: cgReferences(built.subjects).units,
        prompt: built.prompt,
        negativePrompt: built.negativePrompt,
        ...(built.characterPrompts?.length ? { characterPrompts: built.characterPrompts } : {}),
        ...SCENE_SIZE,
        debugMode: options.debugMode,
      });
    },
    async save(art) {
      let replaced: Paint | undefined;
      let ended: string | undefined;
      const saved = await updateCg(deps, runId, beat, writtenAt, ({ filmEnd, ...cg }) => {
        if (cg.art?.state !== "pending" || cg.art.at !== at) return null;
        replaced = cg.art;
        // #3218: an end picture belongs to the picture its film starts from, so a new one lets go of it.
        ended = art.state === "ready" ? filmEnd?.file : undefined;
        const left = art.state === "failed" && tried ? { ...art, connection: tried } : art;
        // #3169: without its picture there is no film: it waits for the same tap, or reads as stopped.
        const film =
          cg.film?.state === "pending" && art.state !== "ready"
            ? { ...cg.film, state: art.state === "waiting-consent" ? art.state : ("stopped" as const) }
            : cg.film;
        return {
          ...cg,
          art: withKeptPicture(left, replaced),
          ...(film ? { film } : {}),
          ...(filmEnd && !ended ? { filmEnd } : {}),
        };
      });
      if (!saved?.changed) return false;
      const now = saved.beat.cg?.art;
      // A repaint replaces the picture it painted over; only a gallery image of ours is deleted, and only once
      // the Album shows the new picture too.
      if (now?.state === "ready") {
        await updateAlbumPicture(deps, runId, albumKey(beat.key, beat.i), saved.beat.cg!);
        await releaseReplacedImage(deps, replaced, now);
        await removeFilm(deps, ended);
        // #3154: the player has read the line they asked for it on, and may have read past the scene by now.
        if (saved.beat.cg?.asked) {
          await markCgSeen(deps, runId, beat.key, beat.i).catch((error: unknown) =>
            deps.runtime.logger.warn(
              "[otome-forge] keeping the asked key image %s in the album failed: %s",
              albumKey(beat.key, beat.i),
              error instanceof Error ? error.message : String(error),
            ),
          );
        }
      }
      return true;
    },
  });
}

/** What the Album keeps of a CG: its picture and (#3169) its film, or null while it has no picture. */
function albumPicture({ art, film }: BeatCg): Pick<AlbumCg, "url" | "ref" | "film"> | null {
  if (!art?.url || !art.ref) return null;
  return {
    url: art.url,
    ref: art.ref,
    ...(film?.url && film.seconds ? { film: { url: film.url, seconds: film.seconds } } : {}),
  };
}

/**
 * Points the Album's CG entry for `key` at the picture its record now shows (a repaint of an unlocked CG) and (#3169) at
 * its film, so the keepsake follows the beat instead of holding what the repaint replaced. A film the entry lets go of
 * is removed. Never throws: the CG is painted. False when the Album could not be saved and may still name the old film.
 */
async function updateAlbumPicture(deps: ArtDeps, runId: string, key: string, cg: BeatCg): Promise<boolean> {
  const picture = albumPicture(cg);
  if (!picture) return true;
  let old: AlbumCg["film"];
  let saved = true;
  await updateIfChanged(deps.store, runDocTarget("state", stateId(runId)), normalizeState, (current) => {
    const at = current.album.cgs.findIndex((entry) => entry.key === key);
    if (at < 0) return undefined;
    const { film, ...entry } = current.album.cgs[at];
    if (entry.ref === picture.ref && film?.url === picture.film?.url) return undefined;
    old = film;
    const cgs = [...current.album.cgs];
    cgs[at] = { ...entry, ...picture };
    return { ...current, album: { ...current.album, cgs } };
  }).catch((error: unknown) => {
    saved = false;
    deps.runtime.logger.warn(
      "[otome-forge] moving the album's key image %s to its new picture failed: %s",
      key,
      error instanceof Error ? error.message : String(error),
    );
  });
  if (saved && old && old.url !== picture.film?.url) await removeFilm(deps, old.url);
  return saved;
}

// #3169: the film of an animated scene

/** Whether a paint of this CG makes a film too: an animated scene, and not one replayed that has none of its own. */
const filmsWith = (run: RunDocuments, beat: Beat, { animated }: { animated: boolean }): boolean => {
  const progress = run.state.chapters[beat.key];
  return animated && (!!beat.cg?.film || !(progress?.completed || beat.i < (progress?.beatsRead ?? 0)));
};

/** The record a film starts on: pending beside the old film, which plays until the new one is made. */
const filming = (film: CgFilm | undefined, at: string, state: CgFilm["state"] = "pending"): CgFilm => ({
  state,
  at,
  ...(film?.url ? { url: film.url, seconds: film.seconds } : {}),
});

/** What a CG keeps when no film comes from its picture: the film it had, or none. */
const keptFilm = (film: CgFilm | undefined) => (film?.url ? { film: filming(film, film.at, "ready") } : {});

/** #3169: painted explicit while the videos' rating or Heat no longer allows that: no film starts from this picture. */
const tooExplicit = (cg: BeatCg | undefined, plan: { explicit: boolean }) =>
  cg?.prompt?.rating === "explicit" && !plan.explicit;

/** Whether the picture a film starts from is there. A repaint in flight replaces it, so there is none then. */
const filmable = (runId: string, beat: Beat) => {
  const art = cgView(runId, beat)?.art;
  return art?.state !== "pending" && !!art?.ref?.startsWith(GALLERY_REF_PREFIX);
};

/**
 * #3218: an animated scene's last frame, painted as its key image is: on its connection, in its style and rating, with
 * the same people, from the scene up to the moment and then `end`, what the film's prompt says that frame shows. In
 * sentence prompts the key image goes along, so the place, the light and the style stay its own. It takes its turn on
 * the image connection, and `check`, the film's own, runs again right before it is paid for. Resolves it as a data URL;
 * one painted from the same before is taken again. Undefined, and the film is made without it, when it fails, when the
 * settings changed meanwhile, or when it would show a child friend. Never throws.
 */
async function endPicture(
  deps: ArtDeps,
  runId: string,
  beat: Beat,
  end: string,
  {
    check,
    update,
    debugMode,
    active,
    signal,
  }: {
    check: () => Promise<PaintCheck>;
    update: (change: (cg: BeatCg) => BeatCg | null) => ReturnType<typeof updateCg>;
    debugMode: boolean;
    active?: () => boolean;
    signal: AbortSignal;
  },
): Promise<string | undefined> {
  const label = `the end picture of film ${albumKey(beat.key, beat.i)}`;
  /** All it is painted from, as it is now, with a fingerprint of it. */
  const read = async () => {
    const stored = await readBeat(deps.store, runId, beat.key, beat.i);
    const frame = await frameOf(deps, runId, stored ?? beat);
    const painting = await paintingOf(deps, runId, frame, debugMode);
    const scene = [...frame.lines.slice(0, frame.at + 1).map(sceneLine), end];
    const from = [painting.basis, painting.rating, painting.style, frame.cg.art?.ref, scene];
    return { ...frame, painting, scene, basis: (await digest(JSON.stringify(from))).slice(0, 16) };
  };
  try {
    const { run, cg, lines, plan, painting, scene, basis } = await read();
    const { connectionId } = plan;
    if (!connectionId || childrenNamed(run.friends, end).length) return undefined;
    const kept = cg.filmEnd?.basis === basis ? await readEndPicture(deps, cg.filmEnd.file) : undefined;
    if (kept) return kept;
    const images = imagesOf(deps);
    let written: CgWrittenPrompt | undefined;
    const painted = paintRecord(deps, {
      connectionId,
      label,
      active,
      signal,
      async check(): Promise<PaintCheck> {
        const film = await check();
        if (film !== "paint") return film;
        const now = await read();
        return now.basis === basis && endPictureOn(now.run.world) ? "paint" : "stopped";
      },
      async prepare() {
        written = await painting.write(scene, scene.length - 1);
      },
      async paint() {
        if (!written || drawnChildren(run, lines, written).length) return "stopped";
        const people = await loadedReferences(deps, label, painting.subjects);
        const first = painting.style.tagged === true ? null : await images.cardAvatarImage(cg.art?.url ?? "");
        const image = await images.generateImage({
          connectionId,
          name: painting.subjects[0]?.person.name.split(/\s+/)[0] || "Scene",
          ...painting.prompt(written, { references: people.map(({ name }) => name), earlier: !!first }),
          // At most CG_PEOPLE_MAX people and the scene: what the Engine sends (REFERENCES_MAX).
          referenceImages: [
            ...people.map((person) => person.image),
            ...(first ? [`data:${first.mime};base64,${first.base64}`] : []),
          ],
          characters: people.length,
          ...SCENE_SIZE,
          debugMode,
        });
        return signal.aborted ? "stopped" : { url: await saveEndPicture(deps, runId, image) };
      },
      discard: (made) => removeFilm(deps, made.url),
      async save({ state, url }) {
        if (state !== "ready") return false;
        let old: string | undefined;
        const saved = await update(({ filmEnd, ...now }) => {
          old = filmEnd?.file;
          return { ...now, filmEnd: { file: url!, basis } };
        });
        if (saved?.changed && old !== url) await removeFilm(deps, old);
        return !!saved?.changed;
      },
    });
    // Its turn on the image connection lasts until the image is back; a stop waits for neither.
    const stopped = new Promise<null>((resolve) =>
      signal.addEventListener("abort", () => resolve(null), { once: true }),
    );
    const art = await Promise.race([painted, stopped]);
    return art?.state === "ready" ? await readEndPicture(deps, art.url) : undefined;
  } catch (error) {
    deps.runtime.logger.warn(
      "[otome-forge] painting %s failed: %s",
      label,
      error instanceof Error ? error.message : String(error),
    );
    return undefined;
  }
}

/** Makes the film of `beat` (stored, as written at beat.written.at), whose record the caller has marked pending at `at`. */
async function makeFilm(
  deps: ArtDeps,
  runId: string,
  beat: Beat,
  at: string,
  { debugMode, active, signal }: { debugMode: boolean; active?: () => boolean; signal: AbortSignal },
): Promise<void> {
  const mine = (stored: Beat | null | undefined): stored is Beat & { cg: BeatCg } =>
    stored?.written.at === beat.written.at && stored.cg?.film?.state === "pending" && stored.cg.film.at === at;
  const update = (change: (cg: BeatCg) => BeatCg | null) =>
    updateCg(deps, runId, beat, beat.written.at, (cg) => (mine({ ...beat, cg }) ? change(cg) : null));
  const stored = await readBeat(deps.store, runId, beat.key, beat.i);
  if (!mine(stored)) return;
  // The writer read the scene, so the picture may show a child friend its cast leaves out: no film, and no word of it.
  const frame = await frameOf(deps, runId, stored);
  const { connectionId, connection } = filmConnection(frame.run.world, stored.cg.explicit);
  if (drawnChildren(frame.run, frame.lines, stored.cg.prompt).length || !frame.plan.animated || !connectionId) {
    await update(({ film, filmEnd: _end, ...cg }) => ({ ...cg, ...keptFilm(film) }));
    await removeFilm(deps, stored.cg.filmEnd?.file);
    return;
  }
  const label = `film ${albumKey(beat.key, beat.i)}`;
  let written: FilmWrittenPrompt | undefined;
  /** #3218: what goes along with the first frame: the people, and the painted last frame. */
  let people: Pick<ClipPictures, "characterImages"> = {};
  let ending: Pick<ClipPictures, "lastFrameImage"> = {};
  /** Whose failure a failed record tells of: the video connection's once it was asked, else the prompt writer's. */
  let paying = false;
  let refused: unknown;
  /** The prompt for the scene, the settings and the picture as they are now; the kept one while nothing changed. */
  const write = async (): Promise<FilmWrittenPrompt | undefined> => {
    const now = await readBeat(deps.store, runId, beat.key, beat.i);
    if (!mine(now)) return undefined;
    const { run, cg, lines, at: moment, subjects } = await frameOf(deps, runId, now);
    const info = await describeVideos(deps, connectionId);
    const most = info?.characterPictures ?? 0;
    const loaded = most > 0 ? await loadedReferences(deps, label, await outfitCutouts(deps, runId, subjects)) : [];
    people = loaded.length ? { characterImages: loaded.slice(0, most) } : {};
    const chapter = await readChapter(deps.store, runId, beat.key);
    const number = chapter?.number ?? 0;
    const what = animatedScene(arcCovering(await listArcs(deps.store, runId), number), number);
    return writeFilmPrompt(
      deps,
      runId,
      {
        world: run.world,
        people: subjects.map((subject) => subject.person),
        bare: cg.prompt?.rating === "explicit",
        explicit: cg.explicit === true,
        what: cg.offPlan ? "" : (what ?? chapter?.nodes[beat.i]?.guide ?? ""),
        picture: cg.prompt?.text ?? "",
        lines: lines.map(sceneLine),
        at: moment,
        pictured: loaded.length > 0,
        ending: info?.endsOnPicture === true && info.startsFromPicture && endPictureOn(run.world),
      },
      { ref: cg.art?.ref ?? "", connectionId, info },
      written ?? cg.filmPrompt,
      { debugMode, signal },
    );
  };
  const check = async (): Promise<PaintCheck> => {
    const [current, run] = await Promise.all([
      readBeat(deps.store, runId, beat.key, beat.i),
      readRun(deps.store, runId),
    ]);
    if (!run || !mine(current)) return "gone";
    if (signal.aborted || cutBefore(current) || !filmable(runId, current)) return "stopped";
    const plan = await cgPlan(deps, runId, run, current);
    return plan.animated &&
      !tooExplicit(current.cg, plan) &&
      filmConnection(run.world, current.cg.explicit).connectionId === connectionId
      ? "paint"
      : "stopped";
  };
  await paintRecord(deps, {
    connectionId,
    label,
    service: FILM_SERVICE,
    signal,
    active,
    check,
    // A setting that changed while the prompt was written or the end picture painted (the rating, the style, the length)
    // writes it again, so what is paid for follows the ones in force. Each lap needs the player to change one, so it ends.
    async prepare() {
      try {
        for (let next = await write(); next && next !== written; next = await write()) {
          const filmPrompt = (written = next);
          await update((cg) => ({ ...cg, filmPrompt }));
          const lastFrameImage = next.end
            ? await endPicture(deps, runId, beat, next.end, { check, update, debugMode, active, signal })
            : undefined;
          ending = lastFrameImage ? { lastFrameImage } : {};
        }
      } catch (error) {
        refused = error;
        throw error;
      }
    },
    async paint() {
      const ref = (await readBeat(deps.store, runId, beat.key, beat.i))?.cg?.art?.ref;
      if (!written || !ref) return "stopped";
      paying = true;
      return makeClip(
        deps,
        runId,
        { ref, connectionId, written, pictures: { ...people, ...ending } },
        { debugMode, signal },
      );
    },
    discard: (film) => removeFilm(deps, film.url),
    async save({ state, at: ended, url, error }) {
      let replaced: string | undefined;
      let used: string | undefined;
      const saved = await update(({ film, ...cg }) => {
        if (state === "ready") {
          replaced = film?.url;
          const { filmEnd, ...rest } = cg;
          used = filmEnd?.file;
          return { ...rest, film: { state, at: ended, url: url!, seconds: written!.seconds } };
        }
        const left = filming(film, ended, signal.aborted ? "stopped" : state);
        if (left.state !== "failed") return { ...cg, film: left };
        const provider = paying
          ? { job: "video" as const, connectionId, reason: providerReason(error ?? "") }
          : refused instanceof OtomeForgeError
            ? refused.provider
            : undefined;
        return {
          ...cg,
          film: { ...left, error, ...(provider ? { provider } : {}), ...(paying ? { connection } : {}) },
        };
      });
      if (!saved?.changed) return false;
      if (state === "ready") {
        // The Album first, so it never names a file that is gone.
        const moved = await updateAlbumPicture(deps, runId, albumKey(beat.key, beat.i), saved.beat.cg!);
        if (moved && replaced !== url) await removeFilm(deps, replaced);
        await removeFilm(deps, used);
      }
      return true;
    },
  });
}

/**
 * POST /runs/:run/art/film: makes an animated scene's film now (Try again, or one a stop left unmade), from the picture
 * it has. Answers with the record once it is pending; the film is made in the background. One being made, or one made,
 * answers as it is, so no tap pays twice.
 */
export async function filmNow(
  deps: ArtDeps,
  runId: string,
  key: string,
  i: number,
  options: { debugMode: boolean; active?: () => boolean },
): Promise<CgFilm> {
  const [beat, run] = await Promise.all([readBeat(deps.store, runId, key, i), readRun(deps.store, runId)]);
  if (!beat) throw notFound("beat");
  if (!run) throw runNotFound();
  const film = cgView(runId, beat)?.film;
  if (film?.state === "pending" || film?.state === "ready") return film;
  if (film && !videosOn(run.world)) throw noConnection();
  const plan = beat.cg && (await cgPlan(deps, runId, run, beat));
  if (!plan || !filmsWith(run, beat, plan)) throw notFound("animated scene");
  if (!filmable(runId, beat)) throw conflict("This key image is not painted yet.");
  if (tooExplicit(beat.cg, plan)) {
    throw conflict(
      "This picture is explicit, and the video rating or Heat no longer allows that. Set them back to Explicit, or repaint the picture at the new rating.",
    );
  }
  const claim = startFilm(runId, filmOwner(beat));
  if (!claim) throw busy("This film is already being made.");
  const at = new Date().toISOString();
  const saved = await updateCg(deps, runId, beat, beat.written.at, (cg) =>
    filmable(runId, { ...beat, cg }) ? { ...cg, film: filming(cg.film, at) } : null,
  ).catch((error: unknown) => {
    claim.release();
    throw error;
  });
  if (!saved?.changed) {
    claim.release();
    throw sceneChanged();
  }
  void runFilm(deps, runId, saved.beat, at, { ...options, claim });
  return saved.beat.cg!.film!;
}

/** makeFilm for a caller holding the scene's film (startFilm), which it lets go of at the end. Never throws. */
const runFilm = (
  deps: ArtDeps,
  runId: string,
  beat: Beat,
  at: string,
  {
    claim,
    ...options
  }: { debugMode: boolean; active?: () => boolean; claim: NonNullable<ReturnType<typeof startFilm>> },
): Promise<void> =>
  makeFilm(deps, runId, beat, at, { ...options, signal: claim.signal })
    .catch((error: unknown) =>
      deps.runtime.logger.warn(
        "[otome-forge] making the film %s stopped: %s",
        albumKey(beat.key, beat.i),
        error instanceof Error ? error.message : String(error),
      ),
    )
    .finally(claim.release);

/** An ease-off before the key image's line: its film is stopped, and removed if it was made. */
export async function dropFilm(deps: ArtDeps, runId: string, beat: Beat): Promise<void> {
  if (!beat.cg?.film || !cutBefore(beat)) return;
  await stopFilm(runId, filmOwner(beat));
  let url: string | undefined;
  let end: string | undefined;
  await updateCg(deps, runId, beat, beat.written.at, ({ film, filmPrompt: _written, filmEnd, ...cg }) => {
    url = film?.url;
    end = filmEnd?.file;
    return film ? cg : null;
  });
  await releaseFilm(deps, runId, url);
  await removeFilm(deps, end);
}

/** Removes a film its beat let go of, unless the Album keeps it. */
async function releaseFilm(deps: ArtDeps, runId: string, url: string | undefined): Promise<void> {
  if (!url) return;
  const state = await deps.store.readDoc(stateId(runId), normalizeState);
  if (!state?.album.cgs.some((item) => item.film?.url === url)) await removeFilm(deps, url);
}

/** Each CG whose record a start is writing, by run and owner (see startBeatCg). */
const recording = new Map<string, Promise<void>>();

/**
 * Writes the record of a beat's CG: pending, or waiting for the tap (Ask before painting, or the player reviews image
 * prompts). Resolves once it is written, with the beat as it stands, while the paid paint goes on in `painting`. A CG
 * that already has a record is left as it is. A start while another holds the CG's paint (the scene served just as the
 * paint its writing started is under way) waits for that one's record and resolves the stored beat with it, so the
 * reader's first art read sees the CG pending, never missing. Never throws.
 */
export async function startBeatCg(
  deps: ArtDeps,
  runId: string,
  written: Beat,
  options: PaintOptions,
): Promise<{ beat: Beat; painting: Promise<void> }> {
  const idle = { beat: written, painting: Promise.resolve() };
  // #3154: one the player asked for is painted by their tap alone (its review marks it before that).
  if (!written.cg || written.cg.art || written.cg.asked) return idle;
  const writtenAt = written.written.at;
  const owner = ownerOf(written.key, written.i, writtenAt);
  const key = `${runId}|${owner}`;
  const release = startPaint(runId, owner);
  if (!release) {
    await recording.get(key);
    const stored = await readBeat(deps.store, runId, written.key, written.i).catch(() => null);
    return { ...idle, beat: stored?.written.at === writtenAt ? stored : written };
  }
  let recorded = () => {};
  recording.set(key, new Promise<void>((resolve) => (recorded = resolve)));
  const stopped = (error: unknown) =>
    deps.runtime.logger.warn(
      "[otome-forge] painting cg %s stopped: %s",
      albumKey(written.key, written.i),
      error instanceof Error ? error.message : String(error),
    );
  let painting: Promise<void> | null = null;
  let claim: ReturnType<typeof startFilm> = null;
  try {
    const run = await readRun(deps.store, runId);
    const plan = run ? await cgPlan(deps, runId, run, written) : null;
    if (!run || !plan?.connectionId) return idle;
    const wait = run.world.images.ask || options.review === true;
    const state = wait ? "waiting-consent" : "pending";
    const at = new Date().toISOString();
    // #3169: the film's record comes with its picture's, so the reader's first art read sees both.
    const films = filmsWith(run, written, plan);
    if (films && !wait) claim = startFilm(runId, filmOwner(written));
    const saved = await updateCg(deps, runId, written, writtenAt, (cg) =>
      cg.art ? null : { ...cg, art: { state, at }, ...(films ? { film: filming(cg.film, at, state) } : {}) },
    );
    if (!saved?.changed || wait) return { ...idle, beat: saved?.beat ?? written };
    const { beat } = saved;
    painting = paintCg(deps, runId, beat, at, plan.connectionId, { ...options, consent: false })
      .then(() => undefined, stopped)
      .finally(release);
    // Once the picture's own paint has ended, so a tap on the picture never waits for its film.
    if (claim) {
      const held = claim;
      painting = painting.then(() => runFilm(deps, runId, beat, at, { ...options, claim: held }));
    }
    return { beat, painting };
  } catch (error) {
    stopped(error);
    return idle;
  } finally {
    recording.delete(key);
    recorded();
    if (!painting) {
      release();
      claim?.release();
    }
  }
}

/** startBeatCg, resolved once the paint it started has ended. Never throws. */
export async function paintBeatCg(deps: ArtDeps, runId: string, written: Beat, options: PaintOptions): Promise<void> {
  const { painting } = await startBeatCg(deps, runId, written, options);
  await painting;
}

/**
 * POST /runs/:run/art/cg: the tap that paints a beat's CG now (its consent, Retry, or a repaint of a ready one).
 * Waits for the paint and resolves the CG's record as left; a tap while it is painting waits for that paint, so no tap
 * pays twice. #3154: with `line`, the scene has no key image yet and the player asks for one there (askCg). #3169: the
 * same tap makes an animated scene's film, in the background once the picture is ready; one still being made from the
 * picture this replaces is stopped.
 */
export async function paintCgNow(
  deps: ArtDeps,
  runId: string,
  key: string,
  i: number,
  {
    debugMode,
    edited,
    active,
    line,
  }: { debugMode: boolean; edited?: Partial<ImagePrompt>; active?: () => boolean; line?: CgLine },
): Promise<Paint | undefined> {
  const read = async () => {
    const beat = await readBeat(deps.store, runId, key, i);
    if (!beat) throw notFound("beat");
    if (!beat.cg && !line) throw noCg();
    return beat;
  };
  let beat = await read();
  return tapPaint(
    runId,
    async () => ownerOf(key, i, (beat = await read()).written.at),
    async () => {
      const art = cgView(runId, await read())?.art;
      return { value: art, art };
    },
    async () => {
      if (line) beat = await askCg(deps, runId, beat, line, true);
      const run = await readRun(deps.store, runId);
      if (!run) throw runNotFound();
      if (!(await cgPlan(deps, runId, run, beat)).connectionId) throw noConnection();
      const inEdit = await childrenInEdit(deps, runId, run, beat, edited, debugMode);
      const plan = await cgPlan(deps, runId, run, beat, inEdit);
      const { connectionId } = plan;
      if (!connectionId) throw noConnection();
      const films = filmsWith(run, beat, plan);
      const owner = filmOwner(beat);
      await stopFilm(runId, owner);
      let claim = films ? startFilm(runId, owner) : null;
      const at = new Date().toISOString();
      // Repaint (a ready picture) writes its prompt again; Retry and consent keep it,
      // and so does a reviewed Repaint, whose review wrote the new one (cgPromptFor).
      const reviewed = !!edited?.prompt?.trim();
      try {
        const saved = await updateCg(deps, runId, beat, beat.written.at, ({ prompt, film, ...cg }) => ({
          ...cg,
          ...(prompt && (cg.art?.state !== "ready" || reviewed) ? { prompt } : {}),
          art: repainting(cg.art, at),
          ...(claim ? { film: filming(film, at) } : keptFilm(film)),
        }));
        if (!saved) throw sceneChanged();
        if (saved.changed) {
          await paintCg(deps, runId, saved.beat, at, connectionId, {
            debugMode,
            consent: true,
            edited,
            inEdit,
            active,
          });
          if (claim) {
            void runFilm(deps, runId, saved.beat, at, { debugMode, active, claim });
            claim = null;
          }
        }
        return cgView(runId, await read())?.art;
      } finally {
        claim?.release();
      }
    },
  );
}

/**
 * The beat's places and its CG, painted in the background (or left waiting for the tap). The beat writer calls it once
 * per written beat, a rewrite included; it never throws. Resolves once every paint it started has ended (tests wait on
 * it; the writer does not).
 */
export function queueScenePaints(deps: ArtDeps, runId: string, beat: Beat, options: PaintOptions): Promise<void> {
  return Promise.all([
    paintBeatPlaces(deps, runId, beat.places, options),
    paintBeatCg(deps, runId, beat, options),
  ]).then(() => undefined);
}

// Unlocking

/**
 * POST /runs/:run/art/cg/seen: adds the beat's CG to the album once it has a picture and the beat has been read to the
 * segment it opens on (POST .../read reports how far). `unlocked` is true only on the request that added it. The picture
 * counts whatever its state: a repaint in flight, failed or stopped keeps the old one on screen, so it is the one seen;
 * updateAlbumPicture moves the entry when the new picture lands.
 */
export async function markCgSeen(
  deps: ArtDeps,
  runId: string,
  key: string,
  i: number,
): Promise<{ unlocked: boolean; album: AlbumCg[] }> {
  const [beat, chapter] = await Promise.all([readBeat(deps.store, runId, key, i), readChapter(deps.store, runId, key)]);
  if (!beat || !chapter) throw notFound("beat");
  const cg = beat.cg;
  if (!cg) throw noCg();
  const picture = albumPicture(cg);
  if (!picture) throw conflict("This key image is not painted yet.");
  // An Ease off before the CG's segment keeps readThrough below it, and a beat written ahead (its CG painted with it,
  // its readThrough still 0) is not shown until it is the one being read: a CG never shown is never unlocked.
  const run = await readRun(deps.store, runId);
  const progress = run?.state.chapters[key];
  if ((!cg.asked && beat.readThrough < cg.at) || (!progress?.completed && i > (progress?.beatsRead ?? 0))) {
    throw conflict("This key image has not been shown yet.");
  }
  const units = run?.units ?? [];
  const li =
    cg.cast.map((name) => units.find((unit) => sameName(name, unit.name))?.id).find(Boolean) ??
    chapter.li ??
    chapter.lead;
  const entry: AlbumCg = {
    key: albumKey(key, i),
    ...picture,
    at: new Date().toISOString(),
    ...(li ? { li } : {}),
  };
  const result = await updateIfChanged(deps.store, runDocTarget("state", stateId(runId)), normalizeState, (current) =>
    current.album.cgs.some((item) => item.key === entry.key)
      ? undefined
      : { ...current, album: { ...current.album, cgs: keepNewest([...current.album.cgs, entry], STATE_LIMITS.album) } },
  );
  if (!result) throw runNotFound();
  // A repaint that saved between the read above and this write already moved its entry, and found none: the Album now
  // holds the picture the repaint replaced, which it released. Read the beat again and follow it when it moved on
  // (#2255); one that lands later moves the entry itself through updateAlbumPicture. #3169: its film the same.
  const now = (await readBeat(deps.store, runId, key, i))?.cg;
  const current = now && albumPicture(now);
  if (result.changed && current && (current.ref !== entry.ref || current.film?.url !== entry.film?.url)) {
    await updateAlbumPicture(deps, runId, entry.key, now);
    // The response answers with what the Album holds now, not with the picture the repaint already replaced.
    const moved = await deps.store.readDoc(stateId(runId), normalizeState);
    if (moved) return { unlocked: true, album: moved.album.cgs };
  }
  return { unlocked: result.changed, album: result.value.album.cgs };
}

/**
 * A beat replaced by a rewrite, or removed: deletes its CG's gallery image and (#3169) its film unless the album keeps
 * them, and stops a film being made. Call it after the beat document no longer refers to the image (the Engine refuses to
 * delete an image a document still holds).
 */
export async function releaseBeatArt(
  deps: ArtDeps,
  runId: string,
  beat: Pick<Beat, "key" | "i" | "written" | "cg">,
): Promise<void> {
  const ref = beat.cg?.art?.ref;
  const film = beat.cg?.film;
  try {
    if (film) await stopFilm(runId, filmOwner(beat));
    await releaseFilm(deps, runId, film?.url);
    await removeFilm(deps, beat.cg?.filmEnd?.file);
    if (!ref?.startsWith(GALLERY_REF_PREFIX)) return;
    const state = await deps.store.readDoc(stateId(runId), normalizeState);
    if (state?.album.cgs.some((item) => item.ref === ref)) return;
    await imagesOf(deps).deleteGalleryImage(ref.slice(GALLERY_REF_PREFIX.length));
  } catch (error) {
    deps.runtime.logger.warn(
      "[otome-forge] could not release a replaced key image: %s",
      error instanceof Error ? error.message : String(error),
    );
  }
}
