// A forged Otome Forge world with Wish: the art fixture's world (three love interests, an image connection and an
// image client that counts paid calls), the Wish routes on a fake router, P20 replies for each banner kind, and a
// seeded Math.random as in Gacha Forge's summon-rates regression.
import {
  ROTATION_KINDS,
  addDays,
  snapshotsOf,
  type RotationKind,
} from "../../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/wish.ts";
import assert from "node:assert/strict";
import type {
  OtomeReply,
  RouteDeps,
  RouteHandler,
} from "../../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/http.ts";
import {
  bannerId,
  runDocTarget,
  worldId,
} from "../../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/ids.ts";
import { registerWishRoutes } from "../../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/wish.ts";
import { normalizeBanner } from "../../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/wish.ts";
import { normalizeWorld } from "../../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/world.ts";
import type { OtomeStore } from "../../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/store.ts";
import { artWorld } from "./otome-forge-art.ts";
import { KAI, MIR, SOL } from "./otome-forge-story.ts";

export { KAI, MIR, SOL };

/** GF's summon-rates generator: a linear congruential sequence in [0, 1). */
export function seeded(seed = 0x6f726765) {
  let state = seed >>> 0;
  return () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0), state / 2 ** 32);
}

const look = (name: string, outfitLine: string) => ({ name, outfitLine });

/** A valid P20 reply for `kind`; `featured` is whose banner it is (the 4★ looks of His Wardrobe go to others). */
export function bannerReply(
  kind: RotationKind,
  { featured = KAI, tag = "" }: { featured?: string; tag?: string } = {},
) {
  const others = [KAI, MIR, SOL].filter((li) => li !== featured);
  const snapshots = [featured, others[0], others[1], featured, others[0], featured]
    .slice(0, snapshotsOf(kind))
    .map((li, i) => ({
      li,
      title: `Snapshot ${i + 1}${tag}`,
      text: `SNAPSHOT-${kind}-${i + 1}${tag}: the lamp hums while they share a late tea. Neither says what they mean.`,
    }));
  // #2303: a wardrobe banner's three 3★ looks.
  const looks = [1, 2, 3].map((i) => ({
    title: `Everyday ${i}${tag}`,
    look: look(`Everyday ${i}`, "cotton shirt, grey trousers, canvas shoes"),
  }));
  if (kind === "dates") {
    const place = (name: string) => ({ name, tags: `${name.toLowerCase()}, evening, lanterns, no people` });
    return {
      featured: {
        title: `Lantern Regatta${tag}`,
        premise: "The harbour races paper lanterns at dusk, and a gust capsizes theirs before the first buoy.",
        place: place("The Regatta Pier"),
        scenes: 5,
      },
      four: ["Night Market", "Old Observatory", "Tide Pools"].map((name, i) => ({
        title: `Date ${i + 1}${tag}`,
        premise: `An evening at the ${name}, wandering until the lamps go out.`,
        place: place(name),
        scenes: i + 1,
      })),
      snapshots,
    };
  }
  if (kind === "memories") {
    return {
      featured: {
        title: `Lantern Vigil${tag}`,
        premise: "A storm keeps them in the lamp room until dawn, with one blanket and an argument about the bell.",
        cgBrief: "The lamp room at night, rain on the glass, both of them wrapped in one blanket by the great lens.",
        cgCast: ["Kai", "Ines"],
      },
      four: [others[0], others[1], featured].map((li, i) => ({
        li,
        title: `Moment ${i + 1}${tag}`,
        premise: "A short walk on the quay after the lights come back.",
      })),
      snapshots,
    };
  }
  if (kind === "his-wardrobe") {
    return {
      featured: {
        title: `Harbour Night${tag}`,
        look: look("Harbour Night", "navy greatcoat, brass buttons, white gloves"),
      },
      four: [others[0], others[1], others[0]].map((li, i) => ({
        li,
        title: `Look ${i + 1}${tag}`,
        look: look(`Look ${i + 1}`, "linen shirt, rolled sleeves, leather boots"),
      })),
      looks,
      snapshots,
    };
  }
  return {
    featured: {
      title: `Lantern Silk${tag}`,
      look: look("Lantern Silk", "deep blue silk dress, silver lantern earrings"),
    },
    four: [1, 2, 3].map((i) => ({ title: `Her look ${i}${tag}`, look: look(`Her look ${i}`, "wool coat, red scarf") })),
    looks,
    snapshots,
  };
}

/**
 * #2584: a valid P20 reply for a newcomer's welcome banner: a Memory and a look, a Moment and a look, two everyday looks
 * and two Snapshots. The Snapshots name `li` (anyone, or no one: every one is the newcomer's whatever it says).
 */
export function welcomeReply({ li, tag = "" }: { li?: string; tag?: string } = {}) {
  return {
    featured: {
      title: `First Light${tag}`,
      premise: "They arrive on the last ferry with one bag, and she is the only one on the quay to meet them.",
      cgBrief: "The ferry landing at dusk, lanterns on the water, the two of them an arm's length apart.",
      cgCast: ["Ines"],
    },
    look5: {
      title: `Ferry Coat${tag}`,
      look: look("Ferry Coat", "long grey travelling coat, brass clasp, worn boots"),
    },
    moment: { title: `The Spare Key${tag}`, premise: "She shows them where the spare key to the lamp room is kept." },
    look4: { title: `Market Day${tag}`, look: look("Market Day", "rolled shirt sleeves, canvas apron") },
    looks: [1, 2].map((i) => ({
      title: `At Home ${i}${tag}`,
      look: look(`At Home ${i}`, "knit jumper, loose trousers"),
    })),
    snapshots: [1, 2].map((i) => ({
      ...(li ? { li } : {}),
      title: `Welcome ${i}${tag}`,
      text: `SNAPSHOT-welcome-${i}${tag}: they learn which stair creaks. She pretends not to notice them counting.`,
    })),
  };
}

/** The Wish routes on a fake router; `call` answers like Fastify ({status, body}), with extra params (`li`). */
export function wishRoutes(deps: RouteDeps, runKey: string, active?: () => boolean) {
  const routes = new Map<string, RouteHandler>();
  registerWishRoutes(
    {
      get: (path: string, handler: RouteHandler) => routes.set(`GET ${path}`, handler),
      post: (path: string, handler: RouteHandler) => routes.set(`POST ${path}`, handler),
    },
    deps,
    { active },
  );
  return async (method: "GET" | "POST", path: string, body: object = {}, params: Record<string, string> = {}) => {
    const handler = routes.get(`${method} ${path}`);
    assert.ok(handler, `${method} ${path} is registered`);
    let status = 200;
    let payload: unknown;
    const reply: OtomeReply = {
      status(code) {
        status = code;
        return reply;
      },
      send(value) {
        payload = value;
        return reply;
      },
    };
    const fields = { timeZone: "UTC", debugMode: true };
    const result = await handler(
      {
        method,
        url: path,
        body: method === "POST" ? { ...fields, ...body } : undefined,
        params: { run: runKey, ...params },
        query: method === "GET" ? { ...fields, ...body } : {},
      },
      reply,
    );
    return { status, body: (result === reply ? payload : result) as Record<string, any> };
  };
}

/**
 * The art fixture's world with the Wish routes; `replies` are the model's, in order. The world is created today: its
 * banner rotation counts from the creation day against the real clock, so the shared `at` (a fixed date) would drift
 * into rotation 1 fourteen days after it was written.
 */
export async function wishWorld(options: Parameters<typeof artWorld>[0]) {
  const t = await artWorld(options);
  await ageWorld(t, 0);
  return { ...t, call: wishRoutes(t.deps, options.runKey) };
}

/**
 * Moves the world's creation `days` into the past, so today falls in a later rotation. The banners written so far age
 * with it (#2584: banners are listed by their first day): their days move back as far as the creation day did, to
 * where they lie in a story that old.
 */
export async function ageWorld(t: { store: OtomeStore; runId: string }, days: number) {
  const createdAt = new Date(Date.now() - days * 86_400_000).toISOString();
  const world = await t.store.readDoc(worldId(t.runId), normalizeWorld);
  // As far as the creation day moved, in UTC calendar days (the fixture's requests are in UTC). Rounding the time
  // instead would move them 14 days when a world created December 2 at 23:59 is aged 14 days on December 3 at 00:01,
  // though its creation day moved 13 (to November 19).
  const utcDay = (iso: string) => Math.floor(Date.parse(iso) / 86_400_000);
  const aged = utcDay(world?.createdAt ?? "") - utcDay(createdAt) || 0;
  for (const record of aged ? await t.store.listRun("banner", t.runId) : []) {
    const { key } = normalizeBanner(record.data);
    await t.store.updateDoc(runDocTarget("banner", bannerId(t.runId, key)), normalizeBanner, (banner) => ({
      ...banner,
      startsDay: addDays(banner.startsDay, -aged),
      endsDay: addDays(banner.endsDay, -aged),
    }));
  }
  return t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (current) => ({
    ...current,
    createdAt,
  }));
}

/** One P20 reply holds all the requested plans, keyed by banner kind. */
export const rotationPlan = (featured = KAI, tag = "") =>
  Object.fromEntries(ROTATION_KINDS.map((kind) => [kind, bannerReply(kind, { featured, tag })]));

export const rotationReplies = (featured = KAI, tag = "") => [JSON.stringify(rotationPlan(featured, tag))];

/** Read one kind's regular or seasonal history from the rotation's combined user message. */
export function bannerHistory(user: string, kind: RotationKind, month?: string) {
  const section = user.split(/\n(?="[^"\n]+": )/).find((part) => part.startsWith(`"${kind}": `));
  const prefix = `EARLIER ${month ? month + " " : ""}BANNERS OF THIS KIND (do not repeat): `;
  const line = section?.split("\n").find((text) => text.startsWith(prefix));
  assert.ok(line, `Missing ${month ?? "regular"} history for ${kind}`);
  return line.slice(prefix.length).split("; ");
}
