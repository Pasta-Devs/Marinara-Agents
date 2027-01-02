// Otome Hearth: content settings (Heat, Darkness, Lines & Veils, image rating) and the rules that bound them
// Pure TypeScript shared by both bundles: the client's Content step shows these choices, and the server enforces the
// same rules on every write (the client is never trusted). Prompt wording for each limit is English and never
// localized; the client labels limits through its own literal map of ui.otomeForge.* keys.
//
// The 18+ gate unlocks NSFW Heat, Dark romance and image and video ratings above SFW. Non-consent stays a Line unless the world
// is Dark, its Heat is NSFW and the gate is confirmed; under SFW every sexual item is a Line; outside Dark, nothing
// aimed at the protagonist may be raised above a Line.

export const HEATS = ["sfw", "fade", "explicit"] as const;
export type Heat = (typeof HEATS)[number];

export const DARKNESSES = ["gentle", "angst", "dark"] as const;
export type Darkness = (typeof DARKNESSES)[number];

/** The protagonist's own intimacy role (#1936): optional, NSFW only, and never the love interests'. */
export const MC_ROLES = ["sub", "dom", "switch"] as const;
export type McRole = (typeof MC_ROLES)[number];

export const IMAGE_RATINGS = ["sfw", "suggestive", "explicit"] as const;
export type ImageRating = (typeof IMAGE_RATINGS)[number];

/** allow: may be written; veil: happens off the page only; line: never written, not even implied. */
export const LIMIT_LEVELS = ["allow", "veil", "line"] as const;
export type LimitLevel = (typeof LIMIT_LEVELS)[number];

export const LIMIT_IDS = [
  "violence-others",
  "gore",
  "threats",
  "captivity",
  "manipulation",
  "stalking",
  "violence-to-protagonist",
  "torture",
  "self-harm",
  "dubious-consent",
  "non-consent",
  "pregnancy",
] as const;
export type LimitId = (typeof LIMIT_IDS)[number];

/** One of the player's own limits: their words, at Allow, Veil or Line like a built-in limit. */
export interface CustomLimit {
  text: string;
  level: LimitLevel;
}

export interface ContentSettings {
  heat: Heat;
  darkness: Darkness;
  limits: Record<LimitId, LimitLevel>;
  custom: CustomLimit[];
  /** A Line the player chose can coincide with a default or a temporary lock. Keep that distinction on reload. */
  chosenLines?: LimitId[];
  /** The protagonist's Sub, Dom or Switch preference; absent (the default) leaves it unspecified. NSFW only. */
  mcRole?: McRole;
}

export const CUSTOM_LIMITS_MAX = 10;
export const CUSTOM_LIMIT_TEXT_MAX = 120;

/** How each limit reads inside a prompt (English, never localized). */
export const LIMIT_PROMPT_TEXT: Record<LimitId, string> = {
  "violence-others": "violence toward other people",
  gore: "gore",
  threats: "threats",
  captivity: "captivity",
  manipulation: "manipulation",
  stalking: "stalking",
  "violence-to-protagonist": "a love interest's violence toward the protagonist",
  torture: "torture",
  "self-harm": "self-harm",
  "dubious-consent": "dubious consent",
  "non-consent": "non-consent",
  pregnancy: "pregnancy",
};

/** Sexual items: always Lines while Heat is SFW. */
const SEXUAL: ReadonlySet<LimitId> = new Set<LimitId>(["dubious-consent", "non-consent"]);
/** Menace aimed at the protagonist: only Dark romance may raise these above a Line. */
const AIMED_AT_PROTAGONIST: ReadonlySet<LimitId> = new Set<LimitId>([
  "violence-to-protagonist",
  "dubious-consent",
  "non-consent",
]);

/** The Lines & Veils each Darkness starts from (the design's Dark defaults; Angst and Gentle step down from them). */
export const LIMIT_DEFAULTS: Record<Darkness, Record<LimitId, LimitLevel>> = {
  gentle: {
    "violence-others": "veil",
    gore: "line",
    threats: "veil",
    captivity: "line",
    manipulation: "veil",
    stalking: "line",
    "violence-to-protagonist": "line",
    torture: "line",
    "self-harm": "line",
    "dubious-consent": "line",
    "non-consent": "line",
    pregnancy: "line",
  },
  angst: {
    "violence-others": "allow",
    gore: "veil",
    threats: "allow",
    captivity: "veil",
    manipulation: "allow",
    stalking: "veil",
    "violence-to-protagonist": "line",
    torture: "veil",
    "self-harm": "veil",
    "dubious-consent": "line",
    "non-consent": "line",
    pregnancy: "line",
  },
  dark: {
    "violence-others": "allow",
    gore: "allow",
    threats: "allow",
    captivity: "allow",
    manipulation: "allow",
    stalking: "allow",
    "violence-to-protagonist": "veil",
    torture: "veil",
    "self-harm": "veil",
    "dubious-consent": "veil",
    "non-consent": "line",
    pregnancy: "line",
  },
};

export function defaultLimits(darkness: Darkness): Record<LimitId, LimitLevel> {
  return { ...LIMIT_DEFAULTS[darkness] };
}

/**
 * Keep the player's own Lines even when they match a default or a temporary lock. Other editable levels
 * follow the new Darkness's defaults unless the player changed them.
 */
export function playerLimits(content: ContentSettings, ageGate: boolean): Partial<Record<LimitId, LimitLevel>> {
  const picks: Partial<Record<LimitId, LimitLevel>> = {};
  const { limits, chosenLines } = effectiveContent(content);
  for (const id of LIMIT_IDS) {
    if (
      chosenLines?.includes(id) ||
      (!limitIsFixed(id, content, ageGate) && limits[id] !== LIMIT_DEFAULTS[content.darkness][id])
    )
      picks[id] = limits[id];
  }
  return picks;
}

/** The limits under `darkness`: its defaults, with the levels the player set (playerLimits) kept. */
export function limitsForDarkness(
  darkness: Darkness,
  picks: Partial<Record<LimitId, LimitLevel>>,
): Record<LimitId, LimitLevel> {
  const limits = defaultLimits(darkness);
  for (const id of LIMIT_IDS) limits[id] = picks[id] ?? limits[id];
  return limits;
}

/** Defaults: Heat SFW, Darkness Angst, image rating SFW. */
export const DEFAULT_IMAGE_RATING: ImageRating = "sfw";
/** The player's image style (Settings → Images & videos): a short line of art-style words. */
export const IMAGE_STYLE_MAX = 300;
/** #3169: the longest animated scene the player may ask for (Settings → Images & videos), in seconds. */
export const FILM_SECONDS_MIN = 5;
export const FILM_SECONDS_MAX = 45;
/** #3169: the animated scenes' settings before the player changes them: off. */
export function defaultVideos(): {
  enabled: boolean;
  connectionId: string | null;
  rating: ImageRating;
  maxSeconds: number;
} {
  return { enabled: false, connectionId: null, rating: DEFAULT_IMAGE_RATING, maxSeconds: FILM_SECONDS_MAX };
}
export function defaultContent(): ContentSettings {
  return { heat: "sfw", darkness: "angst", limits: defaultLimits("angst"), custom: [] };
}

/** True when this content needs the 18+ gate: NSFW Heat or Dark romance. */
export function contentNeedsAgeGate(content: Pick<ContentSettings, "heat" | "darkness">): boolean {
  return content.heat !== "sfw" || content.darkness === "dark";
}

/**
 * True when a story may draw on intimacy preferences (#1936): NSFW Heat, Fade or Explicit, which enforceContent only
 * keeps behind the 18+ confirmation. SFW never does, whatever the image rating or Darkness.
 */
export function intimacyOpen(content: Pick<ContentSettings, "heat">): boolean {
  return content.heat !== "sfw";
}

/**
 * #2728: sex scenes go to their own connection: the story's switch is on, a connection is picked for them, and its
 * Heat is NSFW. Otherwise nothing is marked and every scene is written as before.
 */
export const sexHandoff = (world: {
  content: Pick<ContentSettings, "heat">;
  connections: { sex?: string };
  sexScenes?: boolean;
}): boolean => world.sexScenes === true && !!world.connections.sex && intimacyOpen(world.content);

/** Explicit Heat and the Explicit rating: only then may a key image's brief be explicit. */
export function explicitCgAllowed(world: {
  content: Pick<ContentSettings, "heat">;
  images: { rating: ImageRating };
}): boolean {
  return world.content.heat === "explicit" && world.images.rating === "explicit";
}

/** What says whether the animated scenes are on, and their rating (api-types.ts World). */
interface FilmWorld {
  images: { connectionId: string | null; rating: ImageRating };
  videos?: { enabled: boolean; connectionId: string | null; rating: ImageRating };
}

/**
 * #3169: the animated scenes are on: switched on, with a video connection, and an image connection for the picture each
 * film starts from. Off, nothing is planned, written or made for them; the films already made stay.
 */
export const videosOn = (world: FilmWorld): boolean =>
  world.videos?.enabled === true && !!world.videos.connectionId && !!world.images.connectionId;

/** #3218: each film's last frame is painted too, where its video model can end on a picture, unless that is switched off. */
export const endPictureOn = (world: { videos?: { endPicture?: boolean } }): boolean =>
  world.videos?.endPicture !== false;

/** #3169: a film may be explicit: the videos' own Explicit rating, under Explicit Heat, as explicitCgAllowed says of pictures. */
export const explicitFilmAllowed = (world: FilmWorld & { content: Pick<ContentSettings, "heat"> }): boolean =>
  videosOn(world) && world.content.heat === "explicit" && world.videos?.rating === "explicit";

/**
 * Whether a scene writer may mark its key image explicit. #3169: on the node that carries an animated scene the mark is
 * the film's too, so either rating allows it (S/art/cg.ts cgPlan paints that picture explicit only while both do).
 */
export const explicitMarkAllowed = (world: Parameters<typeof explicitCgAllowed>[0] & FilmWorld, animated?: boolean) =>
  explicitCgAllowed(world) || (animated === true && explicitFilmAllowed(world));

/**
 * #2923: a picture its writer marked explicit (a key image's brief, his [explicit selfie: …]) is painted explicit only
 * where explicitCgAllowed, and then the Explicit pictures connection (Settings → Images & videos) paints it, when one is chosen.
 * Every other picture, and every one while none is chosen, paints where it did.
 */
export const paintsOnExplicitConnection = (
  world: { content: Pick<ContentSettings, "heat">; images: { rating: ImageRating; explicitConnectionId?: string } },
  explicit: boolean | undefined,
): boolean => explicit === true && !!world.images.explicitConnectionId && explicitCgAllowed(world);

/** True when this image rating needs the 18+ gate (anything above SFW). */
export function imageRatingNeedsAgeGate(rating: ImageRating): boolean {
  return rating !== "sfw";
}

/** The settings the 18+ gate guards. */
export interface GatedSettings {
  heat: Heat;
  darkness: Darkness;
  imageRating: ImageRating;
  /** #3169: the animated scenes' rating; absent, SFW. */
  videoRating?: ImageRating;
}

/**
 * True when going from `from` to `to` raises a gated setting: Heat, the image rating or the videos' above where it was,
 * or Dark romance from any other Darkness. Lowering a setting, or keeping it, never asks for the gate.
 */
export function raisesGatedSetting(from: GatedSettings, to: GatedSettings): boolean {
  const videoRating = (settings: GatedSettings) => IMAGE_RATINGS.indexOf(settings.videoRating ?? DEFAULT_IMAGE_RATING);
  return (
    HEATS.indexOf(to.heat) > HEATS.indexOf(from.heat) ||
    (to.darkness === "dark" && from.darkness !== "dark") ||
    IMAGE_RATINGS.indexOf(to.imageRating) > IMAGE_RATINGS.indexOf(from.imageRating) ||
    videoRating(to) > videoRating(from)
  );
}

/**
 * True while the limit is held at Line whatever the player picks: sexual items under SFW, items aimed at the
 * protagonist outside Dark, and non-consent unless the world is Dark with NSFW Heat and the gate is confirmed.
 */
export function limitIsFixed(id: LimitId, content: Pick<ContentSettings, "heat" | "darkness">, ageGate: boolean) {
  if (SEXUAL.has(id) && content.heat === "sfw") return true;
  if (AIMED_AT_PROTAGONIST.has(id) && content.darkness !== "dark") return true;
  if (id === "non-consent") return !(ageGate && content.darkness === "dark" && content.heat !== "sfw");
  return false;
}

const limitKey = (text: string) => text.trim().toLowerCase();
const builtInLimit = (key: string) => LIMIT_IDS.find((id) => LIMIT_PROMPT_TEXT[id] === key || id === key);

/** Keep the text being typed intact, but show the same level as the matching built-in or custom row. */
export function customLimitLevel(resolved: ContentSettings, draft: CustomLimit): LimitLevel {
  const key = limitKey(draft.text);
  const id = builtInLimit(key);
  return id ? resolved.limits[id] : (resolved.custom.find((item) => limitKey(item.text) === key)?.level ?? draft.level);
}

/** A saved world can still say Allow where Heat or Darkness now forces a Line. Resolve those and repeated names together. */
export function effectiveContent(content: ContentSettings): ContentSettings {
  const limits = { ...content.limits };
  // Drop a previous pick once the player edits its built-in row. A lock alone never counts as a pick.
  const { chosenLines, ...rest } = content;
  const chosen = new Set(chosenLines?.filter((id) => limits[id] === "line"));
  for (const id of LIMIT_IDS) if (limitIsFixed(id, content, true)) limits[id] = "line";
  const custom = new Map<string, ContentSettings["custom"][number]>();
  for (const limit of content.custom) {
    const key = limitKey(limit.text);
    const id = builtInLimit(key);
    if (id && limit.level === "line") chosen.add(id);
    const previous = id ? limits[id] : custom.get(key)?.level;
    if (previous && LIMIT_LEVELS.indexOf(previous) >= LIMIT_LEVELS.indexOf(limit.level)) continue;
    if (id) limits[id] = limit.level;
    else custom.set(key, limit);
  }
  return { ...rest, limits, custom: [...custom.values()], ...(chosen.size ? { chosenLines: [...chosen] } : {}) };
}

/** The two consent limits, in the order the contract names them (#2279). */
const CONSENT_LIMITS: readonly LimitId[] = ["dubious-consent", "non-consent"];

/**
 * #2279: true while dubious consent or non-consent may still happen, at Allow or as a Veil (off the page): neither is
 * held at Line. limitIsFixed takes the gate as confirmed, as the prompts do. The prompts' open refusal and the Dark
 * notice in Settings → Content both follow this.
 */
export function consentOpen(settings: ContentSettings) {
  const content = effectiveContent(settings);
  return CONSENT_LIMITS.some((id) => content.limits[id] !== "line");
}

/** #2279: the consent limits the player set to Allow (never merely a Veil), in that order. */
export function consentAllowedIds(settings: ContentSettings): LimitId[] {
  const content = effectiveContent(settings);
  return CONSENT_LIMITS.filter((id) => content.limits[id] === "allow");
}

/**
 * The content once the Heat control picks `heat`: SFW drops the protagonist's role; any other Heat takes the limits
 * again from the levels the player kept (`picks`, playerLimits), as a Darkness change does, so a consent limit an SFW
 * round trip held at Line comes back to Allow (#2279). The caller still holds what the new Heat fixes at Line.
 */
export function contentWithHeat(
  content: ContentSettings,
  heat: Heat,
  picks: Partial<Record<LimitId, LimitLevel>>,
): ContentSettings {
  if (heat !== "sfw") return { ...content, heat, limits: limitsForDarkness(content.darkness, picks) };
  const { mcRole: _role, ...rest } = content;
  return { ...rest, heat };
}

/**
 * The content as it may be used: without the gate, Heat drops to SFW and Dark to Angst; fixed limits become Lines;
 * custom limits are trimmed, emptied ones dropped, and capped. Only ever lowers a setting.
 */
export function enforceContent(content: ContentSettings, ageGate: boolean): ContentSettings {
  const heat: Heat = ageGate ? content.heat : "sfw";
  const darkness: Darkness = !ageGate && content.darkness === "dark" ? "angst" : content.darkness;
  const custom = content.custom
    .map((limit) => ({ text: limit.text.trim().slice(0, CUSTOM_LIMIT_TEXT_MAX), level: limit.level }))
    .filter((limit) => limit.text)
    .slice(0, CUSTOM_LIMITS_MAX);
  // The protagonist's role goes with NSFW Heat: lowering Heat, or withdrawing the 18+ confirmation, drops it.
  return effectiveContent({
    heat,
    darkness,
    limits: content.limits,
    chosenLines: content.chosenLines,
    custom,
    ...(content.mcRole && heat !== "sfw" ? { mcRole: content.mcRole } : {}),
  });
}

const isOneOf = <T extends string>(values: readonly T[], value: unknown): value is T =>
  typeof value === "string" && (values as readonly string[]).includes(value);

function field(data: unknown, key: string): unknown {
  return data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>)[key] : undefined;
}

/** Read old saves and drafts with one level per subject. The age gate is applied separately on save. */
export function normalizeContent(data: unknown): ContentSettings {
  const fallback = defaultContent();
  const heat = field(data, "heat");
  const darkness = field(data, "darkness");
  const resolvedDarkness = isOneOf(DARKNESSES, darkness) ? darkness : fallback.darkness;
  const rawLimits = field(data, "limits");
  const limits = defaultLimits(resolvedDarkness);
  for (const id of LIMIT_IDS) {
    const level = field(rawLimits, id);
    if (isOneOf(LIMIT_LEVELS, level)) limits[id] = level;
  }
  const rawCustom = field(data, "custom");
  const custom: CustomLimit[] = [];
  for (const raw of Array.isArray(rawCustom) ? rawCustom : []) {
    const text = field(raw, "text");
    const level = field(raw, "level");
    if (typeof text === "string" && isOneOf(LIMIT_LEVELS, level)) custom.push({ text, level });
  }
  const mcRole = field(data, "mcRole");
  const chosenLines = field(data, "chosenLines");
  return effectiveContent({
    heat: isOneOf(HEATS, heat) ? heat : fallback.heat,
    darkness: resolvedDarkness,
    limits,
    custom: custom.slice(0, CUSTOM_LIMITS_MAX),
    chosenLines: Array.isArray(chosenLines) ? LIMIT_IDS.filter((id) => chosenLines.includes(id)) : [],
    ...(isOneOf(MC_ROLES, mcRole) ? { mcRole } : {}),
  });
}

export function normalizeImageRating(value: unknown): ImageRating {
  return isOneOf(IMAGE_RATINGS, value) ? value : DEFAULT_IMAGE_RATING;
}
