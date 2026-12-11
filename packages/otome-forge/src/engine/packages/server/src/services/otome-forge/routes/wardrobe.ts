// ──────────────────────────────────────────────
// Otome Forge: the Wardrobe (plan M4 "Wardrobe"): complete looks for each love interest and the protagonist, Wear at
// home, Show {{name}}, couple sets and their pair portrait
// ──────────────────────────────────────────────
// GET  /runs/:run/wardrobe                                   → WardrobeView {him, me, couples, noticed, noticing,
//                                                               gifts, figurines}: #2128, her Shop gifts (those her
//                                                               Heat offers) and figurines, each with its paint
//                                                               and picture (#2138, S/art/figurine.ts)
// POST /runs/:run/wardrobe/wear {owner, look, li?}           → {wardrobe}; owner "me" or a love interest's id (also
//                                                               "player" or "li:<id>"); look "base" or an owned,
//                                                               painted look item. Her new look is noticed (P19, by `li`,
//                                                               else the love interest on Home) in the background; his
//                                                               new look gets its faces (M2b expressions), in the
//                                                               background
// POST /runs/:run/wardrobe/show {look, li?}                  → ShowResult {reactions, line, face?, grants}; P24 (on the
//                                                               Messages connection, job "chat") for every love
//                                                               interest in one call (or one when `li` is given), and
//                                                               +5 affection the first time she shows each that look
// POST /runs/:run/wardrobe/pair {hers, prompt?, negativePrompt?} → {art}; paints the set's pair portrait (1 image)
// POST /runs/:run/wardrobe/pair/prompt {hers}                → {prompt, negativePrompt}
// A look is worn once painted: only its image can stand on Home. Wearing is idempotent. Each love interest's Show
// reaction is saved on the look item and replayed on later opens with no model call; only love interests without a
// saved reaction yet are generated. Its affection lands once per look and love interest, in one revision-checked write
// of the state, within the day's activity cap (one the cap took entirely stays owed to a later Show, while the saved
// reaction still marks the look as shown). Two Shows of the same look at once share one call.
// Home (S/routes/home.ts) shows what is worn: wornLookUrl(unit) on him, cut out there as M3 cuts out every worn look,
// and wornLookUrl(player) on Me with `player.noticed` (P19, written here) under it; `noticingLooks` tells it the line
// is on its way.
// The view shows each look, face and couple half as its saved cut-out once ready (`cut` names those) and queues the
// missing ones, free, as Home does (S/art/cutout.ts viewCutouts); the client cleans the rest in the browser meanwhile.
// #2583: a costume (SH/costumes.ts: a Shop costume, or Underwear) is listed among its wearer's looks with `costume`;
// until its look is written (S/items/costume.ts) it has no name or description and counts as unopened, and its first
// open writes it.
import { z } from "zod";
import type {
  LiId,
  Paint,
  Player,
  RunState,
  Unit,
  World,
} from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { parseAltFormItemId } from "../../../../../client/src/features/otome-forge/shared/alternate-form.js";
import { parseCostumeItemId } from "../../../../../client/src/features/otome-forge/shared/costumes.js";
import { AFFECTION_EARNINGS } from "../../../../../client/src/features/otome-forge/shared/economy.js";
import { isEngineArt } from "../../../../../client/src/features/otome-forge/shared/engine-art.js";
import { FACES, isFace, type Face } from "../../../../../client/src/features/otome-forge/shared/faces.js";
import { figurineSceneKey, giftsFor } from "../../../../../client/src/features/otome-forge/shared/shop.js";
import {
  BASE_LOOK,
  NOTICED_WORDS_MAX,
  SHOW_WORDS_MAX,
  type CoupleSet,
  type LookView,
  type ShowReaction,
  type ShowResult,
  type WardrobeGrant,
  type WardrobeView,
} from "../../../../../client/src/features/otome-forge/shared/wardrobe.js";
import {
  ITEM_RARITY,
  isItemId,
  isLookKind,
  type Item,
} from "../../../../../client/src/features/otome-forge/shared/wish.js";
import {
  addOutfit,
  hasArt,
  itemArtView,
  lookWearer,
  outfitOf,
  pairPrompt,
  pairView,
  paintPairNow,
} from "../art/outfits.js";
import { viewCutouts } from "../art/cutout.js";
import { figurinePicture, queueFigurineCutouts, type FigurineDeps } from "../art/figurine.js";
import { paintView, updateIfChanged } from "../art/paint.js";
import { generateJson, runForeground } from "../generation.js";
import { OtomeForgeError, debugModeOf, parseBody, runParam, type RegisterRoutes, type RouteDeps } from "../http.js";
import { isLiId, itemId, playerId, runDocTarget, stateId, unitId } from "../ids.js";
import { revealAlternateForm } from "../items/alternate-form.js";
import { STORY_KINDS } from "../items/character-story.js";
import { couplesOf, ownedItems, readItem, readItems, readOwnedItem } from "../items/open.js";
import { CG_PEOPLE_MAX, noticedMessages, showAllMessages, showMessages } from "../prompts.js";
import {
  LINE_TOKENS,
  LineReplySchema,
  ShowAllReplySchema,
  ShowReplySchema,
  checkLine,
  type ShowAllReply,
} from "../items/replies.js";
import { normalizePlayer } from "../schemas/player.js";
import { normalizeState, readRun, readyFaces, type RunDocuments } from "../schemas/state.js";
import { normalizeUnit } from "../schemas/unit.js";
import { normalizeItem } from "../schemas/wish.js";
import { grant } from "../state/rewards.js";

const PROMPT_MAX = 4000;
const LookId = z.string().min(1).max(80);
const WearBody = z.object({ owner: z.string().min(1).max(84), look: LookId, li: z.string().max(80).optional() });
const ShowBody = z.object({ li: z.string().min(1).max(80).optional(), look: LookId });
// #2719: a reviewed prompt carries each person's NovelAI caption as a paragraph of its own (S/prompts.ts
// withCaptionLines), so it has room for the shared prompt and one caption each.
const PairBody = z.object({
  hers: LookId,
  prompt: z
    .string()
    .max(PROMPT_MAX * (1 + CG_PEOPLE_MAX))
    .optional(),
  negativePrompt: z.string().max(PROMPT_MAX).optional(),
});
const PairPromptBody = z.object({ hers: LookId });
const RevealBody = z.object({ look: LookId });

const notFound = (what: string) => new OtomeForgeError(404, `No such ${what}.`, "not-found");
const badRequest = (message: string) => new OtomeForgeError(400, message, "bad-request");

/** The `firsts` key that marks the first Show of a look to a love interest (its affection paid). */
export const showFirst = (look: string) => `show:${look}`;

/** The run's love interests that have a bible, in cast order. */
const castOf = (run: RunDocuments): Unit[] =>
  Object.keys(run.state.lis).flatMap((li) => run.units.filter((unit) => unit.id === li && unit.bible));

/** `owner` as the wardrobe names it: the protagonist, or one of the run's love interests (else a 404). */
function ownerOf(value: string, run: RunDocuments): { kind: "me" } | { kind: "li"; unit: Unit } {
  if (value === "me" || value === "player") return { kind: "me" };
  const li = value.startsWith("li:") ? value.slice(3) : value;
  const unit = isLiId(li) ? castOf(run).find((candidate) => candidate.id === li) : undefined;
  if (!unit) throw notFound("love interest");
  return { kind: "li", unit };
}

// ── The view ──

function baseLook(runId: string, owner: "me" | LiId, person: Unit | Player, worn: boolean): LookView {
  const art = paintView(runId, owner === "me" ? "player" : `li:${owner}`, person.art) ?? null;
  const look =
    "identityLine" in person
      ? {
          identityLine: person.identityLine || person.bible?.look.identityLine,
          outfitLine: person.outfitLine || person.bible?.look.outfitLine,
        }
      : person.look;
  return {
    id: BASE_LOOK,
    owner,
    name: "",
    description: [look?.identityLine, look?.outfitLine].filter(Boolean).join("\n"),
    ...(person.portrait ? { url: person.portrait } : {}),
    art,
    worn,
    wearable: true,
    unopened: false,
  };
}

function itemLook(runId: string, item: Item, owner: "me" | LiId, worn: string | undefined, world: World): LookView {
  const outfit = outfitOf(item);
  // #2583: a costume says which one it is; until its look is written the client names it by that.
  const costume = parseCostumeItemId(item.id)?.costume;
  // #2646: an alternate form from a love interest's bible; while spoilered, conceal its name, description, and image.
  const alternateForm = !!parseAltFormItemId(item.id);
  const art = itemArtView(runId, item);
  if (alternateForm && item.spoilered) {
    return {
      id: item.id,
      owner,
      name: "",
      item: { kind: item.kind, rarity: ITEM_RARITY[item.kind], title: "" },
      art: art ? { state: art.state, at: art.at } : null,
      worn: false,
      wearable: false,
      unopened: false,
      alternateForm: true,
      spoilered: true,
    };
  }
  return {
    id: item.id,
    owner,
    name: item.look?.name ?? (costume ? "" : item.title),
    description: item.look?.outfitLine,
    item: { kind: item.kind, rarity: ITEM_RARITY[item.kind], title: item.title },
    ...(outfit ? { url: outfit.url } : {}),
    art,
    worn: worn === item.id,
    wearable: !!outfit,
    unopened:
      !alternateForm &&
      ((!!costume && !item.look) ||
        (STORY_KINDS.has(item.kind) && !item.story) ||
        (hasArt(item) && !item.art && !!world.images.connectionId)),
    ...(STORY_KINDS.has(item.kind) ? { story: item.story } : {}),
    ...(costume ? { costume } : {}),
    ...(alternateForm ? { alternateForm: true as const } : {}),
  };
}

/** Love interests noticing her look right now, by `${runId}|${look}` (P19 runs in the background). */
const noticing = new Set<string>();

/**
 * The looks a love interest of the run is noticing right now. The Wardrobe and Home ask again until the one she wears
 * lands; a look she has left may still be queued, but no line can arrive for it (schemas/player.ts): not waited on.
 */
export const noticingLooks = (runId: string) =>
  [...noticing].filter((key) => key.startsWith(`${runId}|`)).map((key) => key.slice(runId.length + 1));

export async function wardrobeView(deps: FigurineDeps, runId: string): Promise<WardrobeView> {
  // Asked before the reads: a line that lands while they run then answers "on its way", never "none and done".
  const noticingNow = noticingLooks(runId);
  const run = await readRun(deps.store, runId);
  if (!run) throw notFound("Otome Hearth story");
  const allItems = await readItems(deps.store, runId);
  const looks = ownedItems(run, allItems).filter((item) => isLookKind(item.kind));
  const owned = new Set(run.state.owned.items);
  // 0.21.0: a look won from Wish and not looked at yet carries its dot.
  const unseen = new Set(run.state.owned.unseen);
  const marked = (look: LookView): LookView => (unseen.has(look.id) ? { ...look, new: true } : look);
  const cutouts = viewCutouts(deps, runId);
  const player = { id: "player", cutouts: run.player.cutouts ?? {} };
  /** `url` as shown: its wearer's cut-out once ready (pushed onto `cut`), else as painted. */
  const shown = (wearer: Pick<Unit, "id" | "cutouts">, url: string, cut: string[]) => {
    const cutout = cutouts.ready(wearer, url);
    if (cutout) cut.push(cutout);
    return cutout ?? url;
  };
  const cutLook = (wearer: Pick<Unit, "id" | "cutouts">, view: LookView): LookView => {
    const cut: string[] = [];
    const faces = view.faces
      ? (Object.fromEntries(
          Object.entries(view.faces).map(([face, url]) => [face, url && shown(wearer, url, cut)]),
        ) as LookView["faces"])
      : undefined;
    return {
      ...view,
      ...(view.url ? { url: shown(wearer, view.url, cut) } : {}),
      ...(faces ? { faces } : {}),
      ...(cut.length ? { cut } : {}),
    };
  };
  const cutHalf = <T extends { url?: string }>(wearer: Pick<Unit, "id" | "cutouts"> | undefined, half: T) => {
    const cut: string[] = [];
    const url = half.url && wearer ? shown(wearer, half.url, cut) : half.url;
    return { ...half, ...(url ? { url } : {}), ...(cut.length ? { cut: true as const } : {}) };
  };
  const him: WardrobeView["him"] = {};
  for (const unit of castOf(run)) {
    const views = [
      baseLook(runId, unit.id, unit, !unit.wornOutfit),
      ...looks
        .filter((item) => lookWearer(item) === `li:${unit.id}`)
        .map((item) => marked(itemLook(runId, item, unit.id, unit.wornOutfit, run.world))),
    ];
    him[unit.id] = views.map((view) => {
      // His faces are read on the painted look, before it is shown as its cut-out. Painted means all five are Otome's
      // paints: an Engine sprite's saved cut-out is a gallery file too, so this is read before cutLook swaps them in.
      const faces = view.url ? readyFaces(run.world, unit, view.url) : undefined;
      const painted = !!faces && FACES.every((face) => faces[face] && !isEngineArt(faces[face]));
      return cutLook(unit, faces ? { ...view, faces, ...(painted ? { facesPainted: true as const } : {}) } : view);
    });
  }
  const shownTo = (item: Item) => {
    const ids = new Set<LiId>(Object.keys(item.shownReactions ?? {}));
    for (const [li, liState] of Object.entries(run.state.lis)) {
      if (liState.firsts[showFirst(item.id)]) ids.add(li);
    }
    return [...ids];
  };
  const me = [
    baseLook(runId, "me", run.player, !run.player.wornOutfit),
    ...looks
      .filter((item) => lookWearer(item) === "player")
      .map((item) =>
        marked({ ...itemLook(runId, item, "me", run.player.wornOutfit, run.world), shownTo: shownTo(item) }),
      ),
  ].map((view) => cutLook(player, view));
  const couples: CoupleSet[] = couplesOf(allItems)
    .filter(({ his, hers }) => owned.has(his.id) || owned.has(hers.id))
    .map(({ his, hers }) => {
      const hisOutfit = outfitOf(his);
      const herOutfit = outfitOf(hers);
      const complete = owned.has(his.id) && owned.has(hers.id);
      return {
        his: cutHalf(
          run.units.find((unit) => unit.id === his.li),
          {
            id: his.id,
            li: his.li,
            name: his.look?.name ?? his.title,
            owned: owned.has(his.id),
            ...(hisOutfit ? { url: hisOutfit.url } : {}),
          },
        ),
        hers: cutHalf(player, {
          id: hers.id,
          name: hers.look?.name ?? hers.title,
          owned: owned.has(hers.id),
          ...(herOutfit ? { url: herOutfit.url } : {}),
        }),
        complete,
        pair: pairView(runId, run.state.album.cgs, hers.id),
        canPaintPair: complete && !!hisOutfit && !!herOutfit && !!run.world.images.connectionId,
      };
    });
  await cutouts.queue();
  return {
    him,
    me,
    couples,
    noticed: run.player.noticed,
    noticing: noticingNow.includes(run.player.wornOutfit ?? ""),
    // An aphrodisiac bought under NSFW Heat stays owned, and is listed (and given) only while Heat is NSFW.
    gifts: Object.fromEntries(
      giftsFor(run.world.content).flatMap((gift) => {
        const count = run.state.owned.gifts[gift] ?? 0;
        return count > 0 ? [[gift, count]] : [];
      }),
    ),
    // A painted figurine's cut-out is queued here too, as Home and the Shop do (no model or image call): without it a
    // figurine whose cut-out was never queued reads as still being cut out, and the Wardrobe would poll for it.
    figurines: (
      await queueFigurineCutouts(
        deps,
        runId,
        castOf(run).filter((unit) => run.state.owned.figurines[unit.id]),
      )
    ).map((unit) => ({ li: unit.id, ...figurinePicture(runId, unit), story: { key: figurineSceneKey(unit.id) } })),
  };
}

// ── Wear at home ──

/**
 * A look item `wearer` may wear, read without writing anything: owned (409 `locked`), theirs (400) and painted (409
 * `conflict`). The Photo Shoot (S/minigames/photo-shoot.ts) dresses its photo in it without wearing it.
 */
export async function wearableLook(
  deps: Pick<RouteDeps, "store">,
  runId: string,
  look: string,
  wearer: "player" | `li:${string}`,
) {
  if (!isItemId(look)) throw notFound("look");
  const { item } = await readOwnedItem(deps, runId, look);
  if (!isLookKind(item.kind) || lookWearer(item) !== wearer) throw badRequest("That look is not theirs to wear.");
  if (item.spoilered) throw new OtomeForgeError(409, "This alternate form has not been revealed yet.", "locked");
  const outfit = outfitOf(item);
  if (!outfit) throw new OtomeForgeError(409, "That look is not painted yet.", "conflict");
  return { item, outfit };
}

/** A look item `owner` may wear: owned, theirs, and painted (made wearable now if its image was not added yet). */
async function wearableItem(deps: RouteDeps, runId: string, look: string, wearer: "player" | `li:${string}`) {
  const { item, outfit } = await wearableLook(deps, runId, look, wearer);
  await addOutfit(deps, runId, item);
  return { item, outfit };
}

/** Wears `look` ("base" or an outfit id it holds), or leaves the document as it is. */
function wearing<T extends { outfits: Array<{ id: string }>; wornOutfit?: string }>(current: T, look: string) {
  if (look === BASE_LOOK) {
    if (!current.wornOutfit) return undefined;
    const { wornOutfit: _worn, ...rest } = current;
    return rest as T;
  }
  if (current.wornOutfit === look || !current.outfits.some((outfit) => outfit.id === look)) return undefined;
  return { ...current, wornOutfit: look };
}

/**
 * Who notices her new look: `li` when it is one of the cast, else the love interest on Home (`state.home.li`, M3),
 * else the first in cast order (as Home shows the first when none was picked).
 */
export function whoNotices(run: RunDocuments, li?: string): Unit | undefined {
  const cast = castOf(run);
  const of = (id: string | null | undefined) => (id ? cast.find((candidate) => candidate.id === id) : undefined);
  return of(li) ?? of(run.state.home.li) ?? cast[0];
}

/** P19 in the background: the line a love interest says on noticing the look she wears now, once per look worn. */
function noticeLook(deps: RouteDeps, runId: string, look: string, li: string | undefined, debugMode: boolean) {
  const key = `${runId}|${look}`;
  if (noticing.has(key)) return;
  noticing.add(key);
  void runForeground(runId, async () => {
    // Read again in the queue: she may have changed again, or the line was written meanwhile.
    const run = await readRun(deps.store, runId);
    if (!run || run.player.wornOutfit !== look || run.player.noticed?.look === look) return;
    const item = await readItem(deps.store, runId, look);
    const unit = whoNotices(run, li);
    if (!item?.look || !unit) return;
    const { value } = await generateJson(deps, {
      runId,
      job: "chat",
      label: `noticed/${look}`,
      messages: noticedMessages({ world: run.world, player: run.player, unit, state: run.state, look: item.look }),
      schema: LineReplySchema,
      normalize: (reply) => checkLine(reply.text, NOTICED_WORDS_MAX),
      maxTokens: LINE_TOKENS,
      debugMode,
      lane: "foreground",
    });
    const at = new Date().toISOString();
    await updateIfChanged(deps.store, runDocTarget("player", playerId(runId)), normalizePlayer, (current) =>
      current.wornOutfit === look && current.noticed?.look !== look
        ? { ...current, noticed: { li: unit.id, text: value.text, look, at } }
        : undefined,
    );
  })
    .catch((error: unknown) =>
      deps.runtime.logger.warn(
        "[otome-forge] noticing look %s stopped: %s",
        look,
        error instanceof Error ? error.message : String(error),
      ),
    )
    .finally(() => noticing.delete(key));
}

/**
 * #2509: makes the protagonist's `look` wearable (owned, hers and painted, else a 4xx) without wearing it at home: a date
 * or a hangout dresses her in it for that story only (S/story/scene-looks.ts). The everyday look always is.
 */
export async function herLookFor(deps: RouteDeps, runId: string, look: string): Promise<void> {
  if (look !== BASE_LOOK) await wearableItem(deps, runId, look, "player");
}

/** POST .../wardrobe/wear: see the header. */
export async function wearLook(
  deps: RouteDeps,
  runId: string,
  { owner, look, li }: { owner: string; look: string; li?: string },
  { debugMode }: { debugMode: boolean },
): Promise<void> {
  const run = await readRun(deps.store, runId);
  if (!run) throw notFound("Otome Hearth story");
  const who = ownerOf(owner, run);
  const wearer = who.kind === "me" ? "player" : (`li:${who.unit.id}` as const);
  if (look !== BASE_LOOK) await wearableItem(deps, runId, look, wearer);
  if (who.kind === "me") {
    const saved = await updateIfChanged(
      deps.store,
      runDocTarget("player", playerId(runId)),
      normalizePlayer,
      (current) => wearing(current, look),
    );
    if (!saved) throw notFound("Otome Hearth story");
    if (look !== BASE_LOOK && saved.value.noticed?.look !== look) noticeLook(deps, runId, look, li, debugMode);
    return;
  }
  const unit = who.unit;
  const saved = await updateIfChanged(
    deps.store,
    runDocTarget("unit", unitId(runId, unit.id)),
    normalizeUnit,
    (current) => wearing(current, look),
  );
  if (!saved) throw notFound("love interest");
  // His faces for the look he wears now (painted once per look, in the background, while expressions are on).
  deps.art?.queueExpressions(runId, { segments: [{ speaker: unit.name, text: "…" }], choices: [] }, { debugMode });
}

// ── Show off ──

/** One P24 call per `${runId}|${li ?? "*"}|${look}` at a time: a second Show while it runs shares its reactions. */
const showing = new Map<string, Promise<ShowReaction[]>>();

/** Matches each multi-LI reaction entry back to its unit in cast order, or explains what is wrong for a repair turn. */
function normalizeShowAll(raw: ShowAllReply, units: readonly Unit[]): ShowAllReply | string {
  const byId = new Map<LiId, ShowAllReply["lines"][number]>();
  for (const entry of raw.lines) {
    const token = entry.li.trim();
    let unit = units.find((candidate) => candidate.id === token);
    if (!unit) {
      const lowered = token.toLowerCase();
      const byName = units.filter((candidate) => candidate.name.trim().toLowerCase() === lowered);
      if (byName.length === 1) unit = byName[0];
    }
    if (!unit) return `unknown love interest "${entry.li}"`;
    if (byId.has(unit.id)) return `duplicate entry for ${unit.id}`;
    const line = checkLine(entry.text, SHOW_WORDS_MAX);
    if (typeof line === "string") return `${unit.name}: ${line}`;
    byId.set(unit.id, { li: unit.id, text: line.text, face: entry.face });
  }
  const missing = units.filter((unit) => !byId.has(unit.id));
  if (missing.length) {
    return `missing reaction for ${missing.map((unit) => `${unit.name} (${unit.id})`).join(", ")}`;
  }
  return { lines: units.map((unit) => byId.get(unit.id)!) };
}

/** POST .../wardrobe/show: see the header. */
export async function showLook(
  deps: RouteDeps,
  runId: string,
  { li, look }: { li?: string; look: string },
  { debugMode }: { debugMode: boolean },
): Promise<ShowResult> {
  if (look === BASE_LOOK) throw badRequest("Show a look won on Wish.");
  if (!isItemId(look)) throw notFound("look");
  const { run, item } = await readOwnedItem(deps, runId, look);
  const cast = castOf(run);
  const targets = li ? cast.filter((candidate) => candidate.id === li) : cast;
  if (!targets.length) throw notFound("love interest");
  if (lookWearer(item) !== "player" || !item.look) throw badRequest("Only the protagonist's looks can be shown.");
  const toShowReaction = (id: LiId, saved: { line: string; face?: Face }): ShowReaction => ({
    li: id,
    line: saved.line,
    ...(saved.face ? { face: saved.face } : {}),
  });
  const savedReactions = item.shownReactions ?? {};
  const missing = targets.filter((unit) => !savedReactions[unit.id]);
  let reactions: ShowReaction[];
  if (!missing.length) {
    reactions = targets.map((unit) => toShowReaction(unit.id, savedReactions[unit.id]!));
  } else {
    const key = `${runId}|${li ?? "*"}|${look}`;
    let reply = showing.get(key);
    if (!reply) {
      const itemLook = item.look;
      reply = runForeground(runId, async () => {
        const freshItem = (await readItem(deps.store, runId, look)) ?? item;
        const existing = freshItem.shownReactions ?? {};
        const needed = targets.filter((unit) => !existing[unit.id]);
        let merged: Record<LiId, { line: string; face?: Face }> = existing;
        if (needed.length) {
          const now = (await readRun(deps.store, runId)) ?? run;
          let generated: ShowReaction[];
          if (needed.length === 1) {
            const unit = needed[0]!;
            const { value } = await generateJson(deps, {
              runId,
              job: "chat",
              label: `show/${unit.id}/${look}`,
              messages: showMessages({ world: now.world, player: now.player, unit, state: now.state, look: itemLook }),
              schema: ShowReplySchema,
              normalize: (raw) => {
                const line = checkLine(raw.text, SHOW_WORDS_MAX);
                return typeof line === "string" ? line : { text: line.text, face: raw.face };
              },
              maxTokens: LINE_TOKENS,
              debugMode,
              lane: "foreground",
            });
            generated = [{ li: unit.id, line: value.text, ...(isFace(value.face) ? { face: value.face } : {}) }];
          } else {
            const { value } = await generateJson(deps, {
              runId,
              job: "chat",
              label: `show/all/${look}`,
              messages: showAllMessages({
                world: now.world,
                player: now.player,
                units: needed,
                state: now.state,
                look: itemLook,
              }),
              schema: ShowAllReplySchema,
              normalize: (raw) => normalizeShowAll(raw, needed),
              maxTokens: Math.min(2000, Math.max(LINE_TOKENS, needed.length * 220)),
              debugMode,
              lane: "foreground",
            });
            generated = value.lines.map((entry) => ({
              li: entry.li as LiId,
              line: entry.text,
              ...(isFace(entry.face) ? { face: entry.face } : {}),
            }));
          }
          const savedItem = await updateIfChanged(
            deps.store,
            runDocTarget("item", itemId(runId, look)),
            normalizeItem,
            (current) => {
              if (!current.id) return undefined;
              const prev = current.shownReactions ?? {};
              const next: Record<LiId, { line: string; face?: Face }> = { ...prev };
              let changed = false;
              for (const entry of generated) {
                if (next[entry.li]) continue;
                next[entry.li] = { line: entry.line, ...(entry.face ? { face: entry.face } : {}) };
                changed = true;
              }
              return changed ? { ...current, shownReactions: next } : undefined;
            },
          );
          merged =
            savedItem?.value.shownReactions ??
            Object.fromEntries([
              ...Object.entries(existing),
              ...generated.map((entry) => [
                entry.li,
                { line: entry.line, ...(entry.face ? { face: entry.face } : {}) },
              ]),
            ]);
        }
        return targets.map((unit) => toShowReaction(unit.id, merged[unit.id]!));
      }).finally(() => showing.delete(key));
      showing.set(key, reply);
    }
    reactions = await reply;
  }
  let grants: WardrobeGrant[] = [];
  const at = new Date().toISOString();
  const saved = await updateIfChanged(deps.store, runDocTarget("state", stateId(runId)), normalizeState, (current) => {
    grants = [];
    let next: RunState = current;
    for (const unit of targets) {
      const liState = next.lis[unit.id];
      if (!liState || liState.firsts[showFirst(look)]) continue;
      const paid = grant(next, { source: "show-him", li: unit.id, affection: AFFECTION_EARNINGS.showHim });
      // The day's cap took it all: it stays owed, and a later Show pays it.
      if (!paid.granted.affection) continue;
      grants.push({ source: "show-him", li: unit.id, affection: paid.granted.affection });
      next = paid.state;
      const his = next.lis[unit.id]!;
      next = {
        ...next,
        lis: { ...next.lis, [unit.id]: { ...his, firsts: { ...his.firsts, [showFirst(look)]: at } } },
      };
    }
    return grants.length ? next : undefined;
  });
  if (!saved) throw notFound("Otome Hearth story");
  const first = reactions[0]!;
  return { reactions, line: first.line, ...(first.face ? { face: first.face } : {}), grants };
}

// ── Routes ──

export const registerWardrobeRoutes: RegisterRoutes = (router, deps) => {
  const { handle } = deps;

  router.get(
    "/runs/:run/wardrobe",
    handle(async (request) => wardrobeView(deps, runParam(request).runId)),
  );

  router.post(
    "/runs/:run/wardrobe/wear",
    handle(async (request) => {
      const body = parseBody(WearBody, request.body);
      const { runId } = runParam(request);
      await wearLook(deps, runId, body, { debugMode: debugModeOf(request) });
      return { wardrobe: await wardrobeView(deps, runId) };
    }),
  );

  router.post(
    "/runs/:run/wardrobe/show",
    handle(async (request) => {
      const body = parseBody(ShowBody, request.body);
      const { runId } = runParam(request);
      return showLook(deps, runId, body, { debugMode: debugModeOf(request) });
    }),
  );

  router.post(
    "/runs/:run/wardrobe/pair",
    handle(async (request) => {
      const { hers, prompt, negativePrompt } = parseBody(PairBody, request.body);
      const { runId } = runParam(request);
      if (!isItemId(hers)) throw notFound("couple set");
      const art: Paint = await paintPairNow(deps, runId, hers, {
        debugMode: debugModeOf(request),
        edited: { prompt, negativePrompt },
      });
      return { art };
    }),
  );

  router.post(
    "/runs/:run/wardrobe/pair/prompt",
    handle(async (request) => {
      const { hers } = parseBody(PairPromptBody, request.body);
      const { runId } = runParam(request);
      if (!isItemId(hers)) throw notFound("couple set");
      return pairPrompt(deps, runId, hers);
    }),
  );

  router.post(
    "/runs/:run/wardrobe/reveal",
    handle(async (request) => {
      const { look } = parseBody(RevealBody, request.body);
      const { runId } = runParam(request);
      if (!parseAltFormItemId(look)) throw notFound("alternate form");
      await readOwnedItem(deps, runId, look);
      await revealAlternateForm(deps, runId, look);
      return { wardrobe: await wardrobeView(deps, runId) };
    }),
  );
};
