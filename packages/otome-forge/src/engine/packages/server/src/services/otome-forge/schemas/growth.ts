// Otome Hearth: the `${R}:growth:${n}` document (#2689): what story arc n changed in the cast's bibles, her friends' included
// One record per ended arc (S/story/growth.ts writes it). It says who the arc changed, and for each of them the
// top-level bible fields that differ: `before` as they were (null for a field the bible did not have) and `after` as
// they are now. `applied` is false from the moment the model's answer is saved until every bible carries it, so a
// request lost in between is finished from the record, never by a second call. A record that does not read is none.
import { z, type ZodType } from "zod";

export interface GrowthChange {
  /** A love interest's or a friend's id, or GROWTH_PROTAGONIST (S/prompts.ts) for the protagonist. */
  id: string;
  changed: boolean;
  /** Only when changed: each field that differs, as it was (null when the bible had none). */
  before?: Record<string, unknown>;
  /** Only when changed: the same fields as they are now. */
  after?: Record<string, unknown>;
  /** Only when their looks changed: the Image appearance on their unit as the call read it ("" when it had none). */
  appearance?: string;
}

export interface GrowthRecord {
  /** The arc that ended. */
  arc: number;
  at: string;
  applied: boolean;
  /** Everyone whose bible the call was given: the love interests in cast order, her friends, then the protagonist. */
  characters: GrowthChange[];
}

const GrowthSchema: ZodType<GrowthRecord> = z.object({
  arc: z.number().int().min(1),
  at: z.string(),
  applied: z.boolean(),
  characters: z.array(
    z.object({
      id: z.string().min(1),
      changed: z.boolean(),
      before: z.record(z.string(), z.unknown()).optional(),
      after: z.record(z.string(), z.unknown()).optional(),
      appearance: z.string().optional(),
    }),
  ),
});

export function normalizeGrowth(data: unknown): GrowthRecord | null {
  const parsed = GrowthSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}
