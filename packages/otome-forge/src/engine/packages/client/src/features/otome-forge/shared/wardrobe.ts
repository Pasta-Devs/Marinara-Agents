// Otome Hearth: the Wardrobe and the Album: their numbers and wire shapes
// Pure TypeScript shared by both bundles (S/routes/{items,wardrobe,album}.ts answer with these shapes). Everyone
// starts in their base look (his setup portrait, her persona portrait); every other look is an item won on Wish, worn
// once it is painted. A her-look5 names the his-look5 it pairs with as a couple set (SH/wish.ts `coupleWith`).
// Showing a love interest one of her looks pays affection once per look and love interest (SH/economy.ts showHim,
// within the day's activity cap). A love interest may be any gender: the client names them or uses their pronouns.
// #2677: a base look's card offers Repaint where Your cast offers it (standardRepaint),
// and sends it to Your cast's art route (standardLookTarget).
import type { AlbumCg, Favorite, LiId, Noticed, Outfit, Paint, SoundtrackTrack, TimelineEntry } from "./api-types";
import type { CostumeId } from "./costumes";
import type { Face, MusicMood } from "./faces";
import type { KittenView } from "./kitty";
import type { GiftId, OwnedFigurineView } from "./shop";
import type { Arcana } from "./tarot";
import type { ItemKind, ItemView, Rarity } from "./wish";

/** The look everyone starts in. A wardrobe look id is this, or the id of the look's item. */
export const BASE_LOOK = "base";

/**
 * The image a person wears now: their worn outfit's (Wear at home), else their base portrait; "" with neither. Home
 * shows it for each side of Him / Me (S/routes/home.ts and its client), and faces (S/art/expressions.ts,
 * S/schemas/state.ts readyFaces) are painted and read on it.
 */
export function wornLookUrl(person: { outfits: readonly Outfit[]; wornOutfit?: string; portrait?: string }): string {
  const worn = person.wornOutfit ? person.outfits.find((outfit) => outfit.id === person.wornOutfit) : undefined;
  return worn?.url ?? person.portrait ?? "";
}

/**
 * #2509: the looks a chapter's scenes may put each person in, picked by its first scene and kept for all of them (S/story/
 * scene-looks.ts), keyed by WardrobeOwner ("me", or a love interest's id): each list starts with BASE_LOOK. `start` is
 * what each of them wears as the chapter opens; a scene's `wear` changes it from that scene on.
 */
export interface ChapterWardrobe {
  offered: Record<string, string[]>;
  start: Record<string, string>;
}

/** #2509: beside the everyday look, at most this many of someone's owned looks of each rarity, chosen at random. */
export const SCENE_LOOKS: Record<Rarity, number> = { 3: 3, 4: 2, 5: 1 };
/**
 * #2509, #2646: the most looks a chapter offers one person: everyday, the one worn at home, SCENE_LOOKS, Underwear, and an
 * alternate form.
 */
export const SCENE_OFFERED_MAX = 4 + SCENE_LOOKS[3] + SCENE_LOOKS[4] + SCENE_LOOKS[5];

/** P19: what a love interest says on noticing her new look, at most this many words. */
export const NOTICED_WORDS_MAX = 20;
/** P24: his line when she shows him a look, at most this many words. */
export const SHOW_WORDS_MAX = 30;

/** Scripts written without spaces between words. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

/** Words in a line, as P19 and P24 count them: space-separated, and two characters a word in a script without spaces. */
export function lineWords(text: string): number {
  return text
    .trim()
    .split(/\s+/u)
    .filter(Boolean)
    .reduce((sum, token) => sum + (UNSPACED.test(token) ? Math.ceil([...token].length / 2) : 1), 0);
}

/** Whose look: the protagonist, or a love interest. */
export type WardrobeOwner = "me" | LiId;

export interface LookView {
  /** BASE_LOOK, or the look's item id (what `wornOutfit` names once it is worn). */
  id: string;
  owner: WardrobeOwner;
  /** The look's name in the world's language; "" for the base look (the client labels it). */
  name: string;
  /** Existing visual intent for this owned look, without story or Bible secrets. */
  description?: string;
  /** The item it was won as; absent for the base look. */
  item?: { kind: ItemKind; rarity: Rarity; title: string };
  /** The painted full-body image, once there is one: its saved cut-out once ready (`cut`). */
  url?: string;
  /** Its paint as the client should see it: the base look's setup portrait, or the item's first-open paint. */
  art: Paint | null;
  /** Worn now: on Home, and (his) the faces the story shows. */
  worn: boolean;
  /** Painted (the base look always is, once it has a portrait): only a painted look can be worn. */
  wearable: boolean;
  /** True while the item's first open has not happened (POST .../items/:item/open paints it). */
  unopened: boolean;
  /** His ready faces on this look, while expressions are on; each its saved cut-out once ready (`cut`). */
  faces?: Partial<Record<Face, string>>;
  /** All five of `faces` are painted, none of them his Engine sprites: the Wardrobe shows a check for them. */
  facesPainted?: true;
  /** Which of `url` and `faces` are saved cut-outs (no backdrop): shown as they are, never cleaned in the browser. */
  cut?: string[];
  /** A 5★ look (his-look5, her-look5): the first-wear beat (a one-node Character Story), once its first open wrote it. */
  story?: { key: string } | null;
  /** Her looks: the love interests already shown it, whose first Show paid its affection. */
  shownTo?: LiId[];
  /** Won from Wish and not looked at yet (a dot by it until it is clicked). */
  new?: true;
  /**
   * #2583: the costume this look is (SH/costumes.ts). Until its first open has written its look, `name` is "" and it has
   * no `description`: the client names it by this.
   */
  costume?: CostumeId;
  /** #2646: true when this look is a love interest's alternate form from their bible. */
  alternateForm?: true;
  /** #2646: true while an AI-created alternate form stays hidden behind a spoiler card in the Wardrobe. */
  spoilered?: true;
}

/**
 * A couple set: a her-look5 and the his-look5 it names. Shown once she owns either half. A half's `url` is its look's
 * saved cut-out once ready, which its `cut` says (shown as it is, never cleaned in the browser).
 */
export interface CoupleSet {
  his: { id: string; li: LiId | null; name: string; owned: boolean; url?: string; cut?: true };
  hers: { id: string; name: string; owned: boolean; url?: string; cut?: true };
  complete: boolean;
  /**
   * The pair portrait: ready once painted, pending while it paints, failed after a tap that failed, null until then. A
   * painted one keeps its `url` while a repaint paints and after it failed (#2299).
   */
  pair: Paint | null;
  /** Complete and both looks painted: "Paint a pair portrait (1 image)", or its Repaint, may be offered. */
  canPaintPair: boolean;
}

/** GET /runs/:run/wardrobe, and the `wardrobe` of POST .../wardrobe/wear. Each list starts with the base look. */
export interface WardrobeView {
  him: Record<LiId, LookView[]>;
  me: LookView[];
  couples: CoupleSet[];
  /** P19: what a love interest noticed about the look she wears now. */
  noticed: Noticed | null;
  /** A love interest is noticing her new look right now (P19 is being written): read the wardrobe again shortly. */
  noticing: boolean;
  /** A newer Engine is rebuilding a saved cut-out currently shown in this Wardrobe. */
  refreshingCutouts?: boolean;
  /**
   * #2128: the Shop's gifts she owns, gift id → how many: only those she has and the story's Heat offers (SH/shop.ts
   * giftsFor). Date Night gives them from here.
   */
  gifts?: Partial<Record<GiftId, number>>;
  /** #2128: the figurines she bought, in cast order, each with its scene. */
  figurines?: OwnedFigurineView[];
}

/** POST /runs/:run/wardrobe/wear {owner: "me" | <li id>, look: BASE_LOOK | <item id>, li?: who notices her look}. */
export interface WearResult {
  wardrobe: WardrobeView;
}

/** What a Show earned: the first Show of a look to a love interest, within the day's activity cap. */
export interface WardrobeGrant {
  source: "show-him";
  li: LiId;
  affection: number;
}

/** One love interest's reaction when the protagonist shows them a look (P24). */
export interface ShowReaction {
  li: LiId;
  line: string;
  face?: Face;
}

/** Pause between consecutive love-interest voice lines during a Wardrobe Show Off. */
export const SHOW_GAP_MS = 350;

export type ShowSpeakOutcome = "spoken" | "silent" | "stopped" | "failed";

export interface ShowVoicePlayer {
  wouldSpeak: (index: number) => boolean;
  speak: (index: number) => Promise<ShowSpeakOutcome>;
  sleep: (ms: number) => Promise<void>;
  onIndex: (index: number) => void;
}

export interface ShowPlaybackRun {
  done: Promise<number>;
  cancel: () => void;
}

/**
 * Plays voiced Show Off reactions sequentially from `from` through `count - 1`.
 * Advances only after a line finishes speaking ("spoken"), so non-voiced reading stays on the current reaction and
 * manual stops/jumps halt auto-advance cleanly.
 */
export function playShowReactions(count: number, from: number, player: ShowVoicePlayer): ShowPlaybackRun {
  let cancelled = false;
  let wake: (outcome: "stopped") => void = () => undefined;
  const stop = new Promise<"stopped">((resolve) => {
    wake = resolve;
  });
  const done = (async (): Promise<number> => {
    for (let index = Math.max(0, from); index < count; index += 1) {
      if (cancelled) return index;
      player.onIndex(index);
      if (!player.wouldSpeak(index)) return index;
      const outcome = await Promise.race([player.speak(index), stop]);
      if (cancelled || outcome !== "spoken") return index;
      if (index + 1 < count) {
        const waited = await Promise.race([player.sleep(SHOW_GAP_MS).then(() => "ok" as const), stop]);
        if (cancelled || waited === "stopped") return index;
      }
    }
    return count;
  })();
  return {
    done,
    cancel: () => {
      cancelled = true;
      wake("stopped");
    },
  };
}

/** POST /runs/:run/wardrobe/show {look, li?}: each shown love interest's line about her look (P24), and its face. */
export interface ShowResult {
  reactions: ShowReaction[];
  /** First reaction's line and face, kept for single-LI callers. */
  line: string;
  face?: Face;
  grants: WardrobeGrant[];
}

/**
 * An image the Album keeps: a story CG once seen, a Memory's CG once painted, a couple set's pair portrait, a sticker,
 * (#2087) a Photo Shoot photo, (#2151) a Tarot card's painted picture or a Kitty Cards kitten.
 */
export interface AlbumImage {
  key: string;
  url: string;
  ref?: string;
  at: string;
  li?: LiId;
  source: "story" | "memory" | "pair" | "sticker" | "photo" | "card" | "keepsake" | "kitten";
  /** A Memory's title, the couple set's look names, or a photo's place. */
  title?: string;
  /** A sticker's prompt name (mari_laugh), which its saved file is named after. */
  name?: string;
  /** #3169: a story CG's film, the animated scene made from it. */
  film?: AlbumCg["film"];
}

/**
 * A sticker in the Album (#2044): one the player has (`url`, the cut-out once ready), or one of his owed stickers whose
 * paint waits for a tap (`art`: waiting for consent, failed or stopped). `label` is his sticker's own; the protagonist's
 * are labelled by the client.
 */
export interface AlbumSticker {
  id: string;
  owner: "you" | LiId;
  emotion: string;
  name: string;
  label?: string;
  level?: number;
  url?: string;
  art?: Paint;
}

/**
 * A card of the Tarot deck in the Album (#2151): one drawn and claimed for painting, by its deckKey (SH/tarot.ts). `li`
 * is the love interest a card of them, or of the two of them, was cast for (none for the story's one set); `art` is its
 * paint as the client should see it.
 */
export interface AlbumCard {
  key: string;
  card: Arcana;
  li?: LiId;
  art: Paint;
}

/** An owned Memory, Moment or Snapshot, with how far its story has been read (null: it has none, or not yet). */
export interface AlbumMemory extends ItemView {
  read: "unread" | "in-progress" | "done" | null;
  /** Won from Wish and not looked at yet (a dot by it until it is opened). */
  new?: true;
}

/**
 * One soundtrack row: a mood cue with its generated track, or null (the client plays the stock one); or a begun
 * chapter's saved theme, cue `chapter-<key>` (SH/audio.ts chapterMusicCue), named by its chapter.
 */
export type SoundtrackEntry =
  | { cue: MusicMood; track: SoundtrackTrack | null }
  | { cue: string; track: SoundtrackTrack; chapter: { key: string; title: string } };

/** GET /runs/:run/album: only what is unlocked. `tells` are the tells she has learned to read, per love interest. */
export interface AlbumView {
  cgs: AlbumImage[];
  memories: AlbumMemory[];
  timeline: TimelineEntry[];
  favorites: Favorite[];
  soundtrack: SoundtrackEntry[];
  tells: Record<LiId, string[]>;
  /** #2044: the protagonist's five, then each love interest's owed stickers in level order. */
  stickers: AlbumSticker[];
  /** #2087: the Photo Shoot's photos once painted, newest first. Kept out of `cgs`, which Home's back layer reads. */
  photos: AlbumImage[];
  /** #2151: the Tarot deck's drawn cards in Arcana order, then by love interest in cast order. */
  cards: AlbumCard[];
  /**
   * Kitty Cards' painted kittens, hers then the cast's, only those painted and cut out (GET /play's own, each
   * with a `url`); `art` is `pending` while the Album's Repaint paints one again. None with images off.
   */
  kittens: KittenView[];
}

/** POST /runs/:run/items/:item/open */
export interface ItemOpenResult {
  item: ItemView;
  /** The Character Story, Moment or first-wear beat to read (null for an item with none). */
  story: { key: string } | null;
  art: Paint | null;
}

/**
 * Whether the wardrobe has something still on its way, so the client reads it again shortly: a look or a couple set
 * painting, a love interest noticing her look, or a figurine painting or being cut out (#2138: a painted figurine is
 * shown cut out, so the wardrobe keeps reading until its cut-out lands).
 */
export function wardrobeWorking(wardrobe: WardrobeView | undefined): boolean {
  return (
    !!wardrobe &&
    (wardrobe.noticing ||
      wardrobe.refreshingCutouts ||
      [...Object.values(wardrobe.him).flat(), ...wardrobe.me].some((look) => look.art?.state === "pending") ||
      wardrobe.couples.some((couple) => couple.pair?.state === "pending") ||
      !!wardrobe.figurines?.some((figurine) => figurine.art?.state === "pending" || figurine.cutting))
  );
}

/**
 * #2677: the Repaint a base look's card offers, where Your cast offers that look's: with images on, once its portrait
 * is painted. "retry" after a repaint that failed or stopped (its portrait stays, and the card says it did not finish);
 * null while it paints (the card says Painting…), before any portrait, without images, and for every other look.
 */
export function standardRepaint(
  look: Pick<LookView, "id" | "url" | "art">,
  images: boolean,
): "repaint" | "retry" | null {
  if (look.id !== BASE_LOOK || !look.url || !images || look.art?.state === "pending") return null;
  return look.art?.state === "failed" || look.art?.state === "stopped" ? "retry" : "repaint";
}

/** #2677: the art route's target for someone's base look (S/routes/setup.ts), as Your cast's Repaint sends it. */
export const standardLookTarget = (owner: WardrobeOwner) =>
  ({ kind: "look", owner: owner === "me" ? "player" : `li:${owner}` }) as const;
