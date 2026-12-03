import { z } from "zod";

export const SLP_WARDROBE_LOOK_LIMIT = 64;
export const SLP_WARDROBE_TAG_LIMIT = 12;
export const SLP_WARDROBE_SUITABILITIES = ["public", "locked", "both"] as const;
export const SLP_WARDROBE_SOURCE_KINDS = [
  "manual",
  "character",
  "lorebook",
  "text",
  "legacy",
  "storyline",
  "engine",
] as const;

export const slpWardrobeLookInputSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    summary: z.string().trim().min(1).max(180),
    description: z.string().trim().min(1).max(800),
    tags: z.array(z.string().trim().min(1).max(32)).max(SLP_WARDROBE_TAG_LIMIT).default([]),
    suitability: z.enum(SLP_WARDROBE_SUITABILITIES).default("both"),
    enabled: z.boolean().default(true),
  })
  .strict();

export const slpWardrobeLookSchema = slpWardrobeLookInputSchema.extend({
  id: z.string().min(1).max(80),
  source: z
    .object({
      kind: z.enum(SLP_WARDROBE_SOURCE_KINDS),
      label: z.string().trim().max(160).optional(),
    })
    .strict(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export const slpWardrobeImportDraftSchema = slpWardrobeLookInputSchema.extend({
  evidence: z.string().trim().min(1).max(500),
});

export const slpWardrobeSceneSchema = z
  .object({
    wardrobeId: z.string().trim().max(80).nullable().optional(),
    setting: z.string().trim().max(1500),
    action: z.string().trim().max(1500),
    expression: z.string().trim().max(300),
    visualDirection: z.string().trim().max(1500),
    /** What they wear in this photo. Optional so scenes stored before it existed still parse. */
    outfit: z.string().trim().max(300).optional(),
    /**
     * Who is in the photo as an image model knows them ("fubuki (one punch man)"), or null for an
     * original character (0.3.5, player report). Slurp puts it in front of the look.
     */
    subject: z.string().trim().max(120).nullable().optional(),
  })
  .strict();

/** One more picture in a multi-image post: a full scene of its own, because the image model sees nothing else. */
export const slpSceneShotSchema = slpWardrobeSceneSchema.omit({ wardrobeId: true }).strip();

export type SlpSceneShot = z.infer<typeof slpSceneShotSchema>;
export type SlpWardrobeLookInput = z.infer<typeof slpWardrobeLookInputSchema>;
export type SlpWardrobeLook = z.infer<typeof slpWardrobeLookSchema>;
export type SlpWardrobeImportDraft = z.infer<typeof slpWardrobeImportDraftSchema>;
export type SlpWardrobeScene = z.infer<typeof slpWardrobeSceneSchema>;

export function readSlpWardrobeLooks(value: unknown): SlpWardrobeLook[] {
  let parsed = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  const looks: SlpWardrobeLook[] = [];
  const ids = new Set<string>();
  for (const candidate of parsed) {
    const result = slpWardrobeLookSchema.safeParse(candidate);
    if (!result.success || ids.has(result.data.id)) continue;
    ids.add(result.data.id);
    looks.push(result.data);
    if (looks.length >= SLP_WARDROBE_LOOK_LIMIT) break;
  }
  return looks;
}

// ponytail: an English word list on the look's name and tags only (free text such as "sports bra" would match), so looks named in other languages are missed; ceiling is an explicit intimate field on the look.
const INTIMATE_LOOK =
  /\b(?:nude|naked|topless|lingerie|underwear|undies|panties|bra|bralette|thong|briefs|boxers|bikini|swimsuit|swimwear|towel|negligee|babydoll|corset|stockings|garter|boudoir|bathrobe|bodysuit|chemise|nightgown|fishnets)\b/iu;

/** A look that suits a picture showing the body: lingerie, swimwear, a towel, or nothing. Everyday clothes do not. */
export function slpWardrobeLookIntimate(look: SlpWardrobeLook): boolean {
  return INTIMATE_LOOK.test([look.name, ...look.tags].join(" "));
}

export function slpWardrobeLookFits(look: SlpWardrobeLook, access: "public" | "locked"): boolean {
  return look.enabled && (look.suitability === "both" || look.suitability === access);
}

/** The closet a post may choose from: when the picture shows the body, only the intimate looks. */
export function slpWardrobeForPicture(looks: readonly SlpWardrobeLook[], bare: boolean): SlpWardrobeLook[] {
  return bare ? looks.filter(slpWardrobeLookIntimate) : [...looks];
}

/** Compact enough to show the model the complete closet; full descriptions are expanded later. */
export function formatSlpWardrobeCloset(looks: readonly SlpWardrobeLook[]): string {
  return looks
    .filter((look) => look.enabled)
    .map(
      (look) =>
        `- ${look.id} | ${look.name} | ${look.suitability} | ${look.summary}${look.source.kind !== "engine" && look.tags.length ? ` | ${look.tags.join(", ")}` : ""}`,
    )
    .join("\n");
}
