// Otome Hearth: the `${R}:banner:${key}` and `${R}:item:${itemId}` documents (SH/wish.ts holds their shapes)
// Read field by field like every other document, so one damaged field keeps its default. A banner or item that does not
// exist reads with an empty `key` or `id`; callers treat that as missing.
// #2542: a banner may hold the piece for her home its plan wrote (`home`, SH/hearth.ts); one that does not read whole
// is dropped on its own, and the banner stays.
import { z, type ZodType } from "zod";
import { isRecord } from "@helper-kit/readers";
import type { LiId } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { isFace, type Face } from "../../../../../client/src/features/otome-forge/shared/faces.js";
import {
  HOME_PIECE_KINDS,
  HOME_SHAPES,
  PIECE_COLOR,
  pieceIsWhole,
  type HomePiece,
} from "../../../../../client/src/features/otome-forge/shared/hearth.js";
import {
  BANNER_KINDS,
  DATE_SCENES,
  ITEM_KINDS,
  SEASONS,
  isItemId,
  type Banner,
  type Item,
  type ItemLook,
} from "../../../../../client/src/features/otome-forge/shared/wish.js";
import { PaintSchema, field, readFields, text, validItems } from "./common.js";

const TITLE_MAX = 200;
const PREMISE_MAX = 1200;
const SNAPSHOT_MAX = 600;
const LINE_MAX = 600;
/** An illustration brief: one to four sentences that stage the people (S/prompts.ts BRIEF_STAGING), as a CG's. */
const BRIEF_MAX = 1200;

const LookSchema: ZodType<ItemLook> = z.object({
  name: text(TITLE_MAX),
  outfitLine: text(LINE_MAX),
  keepLikeness: z.boolean().optional(),
});
const CgSchema = z.object({
  brief: text(BRIEF_MAX),
  cast: z.array(z.string().max(120)).max(3),
  explicit: z.literal(true).optional(),
  /** Beside an explicit brief: the same moment clothed, painted when the world is lowered (#1951). */
  clothed: text(BRIEF_MAX).optional(),
});
const SnapshotCgSchema = CgSchema.extend({ brief: z.string() });
/** #2303: a pulled date's place: its name in the world's language and English tags for its picture. */
const PLACE_NAME_MAX = 120;
const PlaceSchema = z.object({ name: text(PLACE_NAME_MAX), tags: text(LINE_MAX) });
/** #2542: a home piece's name and its one-sentence line. */
const HOME_NAME_MAX = 120;
const HOME_LINE_MAX = 300;
const PieceColor = z.string().regex(PIECE_COLOR);
const HomePieceSchema: ZodType<HomePiece> = z
  .object({
    id: z.string().min(1).max(80),
    kind: z.enum(HOME_PIECE_KINDS),
    name: z.string().min(1).max(HOME_NAME_MAX),
    line: text(HOME_LINE_MAX),
    shape: z.enum(HOME_SHAPES),
    colors: z.tuple([PieceColor, PieceColor]),
    tags: text(LINE_MAX),
    banner: z.string().max(80).optional(),
  })
  .refine(pieceIsWhole);

const defaultBanner = (): Banner => ({
  key: "",
  kind: "memories",
  rotation: 0,
  startsDay: "",
  endsDay: "",
  featuredLi: "",
  items: { five: [], four: [], three: [] },
  art: null,
  createdAt: "",
  connectionId: "",
  model: "",
});

const itemIds = (value: unknown) => validItems(z.string(), value).filter(isItemId);

export function normalizeBanner(data: unknown): Banner {
  return readFields<Banner>(
    {
      key: z.string().max(80),
      kind: z.enum(BANNER_KINDS),
      rotation: z.number().int().min(0),
      startsDay: z.string().max(10),
      endsDay: z.string().max(10),
      season: z.enum(SEASONS).optional(),
      featuredLi: z.string().max(80),
      items: (value) => ({
        five: itemIds(field(value, "five")),
        four: itemIds(field(value, "four")),
        three: itemIds(field(value, "three")),
      }),
      art: PaintSchema.nullable(),
      home: HomePieceSchema.optional(),
      createdAt: z.string(),
      connectionId: z.string(),
      model: z.string(),
    },
    defaultBanner,
    isRecord(data) ? data : undefined,
  );
}

const defaultItem = (): Item => ({
  id: "",
  kind: "snapshot3",
  banner: "",
  li: null,
  title: "",
  art: null,
  story: null,
  createdAt: "",
});

const ShownReactionSchema = z.object({
  line: text(LINE_MAX),
  face: z.unknown().optional(),
});

function normalizeShownReactions(value: unknown): Record<LiId, { line: string; face?: Face }> | undefined {
  if (!isRecord(value)) return undefined;
  const reactions: Record<LiId, { line: string; face?: Face }> = {};
  for (const [li, entry] of Object.entries(value)) {
    if (!li || li.length > 80) continue;
    const parsed = ShownReactionSchema.safeParse(entry);
    const line = parsed.success ? parsed.data.line.trim() : "";
    if (line)
      reactions[li] = { line, ...(parsed.success && isFace(parsed.data.face) ? { face: parsed.data.face } : {}) };
  }
  return Object.keys(reactions).length ? reactions : undefined;
}

export function normalizeItem(data: unknown): Item {
  const kind = field(data, "kind");
  return readFields<Item>(
    {
      id: z.string().max(80),
      kind: z.enum(ITEM_KINDS),
      banner: z.string().max(80),
      li: z.string().max(80).nullable(),
      title: text(TITLE_MAX),
      premise: text(PREMISE_MAX).optional(),
      sex:
        kind === "memory5" || kind === "moment4" || kind === "date5" || kind === "date4"
          ? z.literal(true).optional()
          : z.undefined(),
      text: text(SNAPSHOT_MAX).optional(),
      look: LookSchema.optional(),
      coupleWith: z.string().max(80).optional(),
      place: PlaceSchema.optional(),
      scenes: z.number().int().min(DATE_SCENES.four.min).max(DATE_SCENES.five.max).optional(),
      cg: (kind === "snapshot3" ? SnapshotCgSchema : CgSchema).optional(),
      art: PaintSchema.nullable(),
      story: z.object({ key: z.string().max(120) }).nullable(),
      voicedLine: text(LINE_MAX).optional(),
      shownReactions: normalizeShownReactions,
      spoilered: z.literal(true).optional(),
      createdAt: z.string(),
    },
    defaultItem,
    isRecord(data) ? data : undefined,
  );
}

export const ITEM_LIMITS = {
  title: TITLE_MAX,
  premise: PREMISE_MAX,
  snapshot: SNAPSHOT_MAX,
  line: LINE_MAX,
  brief: BRIEF_MAX,
  placeName: PLACE_NAME_MAX,
  homeName: HOME_NAME_MAX,
  homeLine: HOME_LINE_MAX,
};
