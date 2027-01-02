// Otome Hearth: route plumbing under /api/otome-forge
// Errors go out as { error, code? }. The client shows `code`, localized as ui.otomeForge.errors.<code>; `error` is
// English for logs and Debug only. A 502 `provider` (#2594, S/generation.ts) adds `provider`: the connection that
// failed and the provider's own reason, which the player reads; it is logged here as it was before it had a code. A
// `declined` or `bad-format` from a model call adds `job` (#2728), so Switch connection changes the connection that
// wrote it (a marked scene's is Sex scenes, not Story).
// Anything else that is not an OtomeForgeError is logged here and hidden behind a 500. Request bodies are never logged.
import type { CapabilityRuntimeHost } from "@marinara-engine/shared";
import type { ZodType } from "zod";
import type {
  BackgroundPlan,
  GenerationJob,
  OtomeErrorBody,
  OtomeErrorCode,
  OtomeProviderFailure,
  SideStoryPlan,
} from "../../../../client/src/features/otome-forge/shared/api-types.js";
import type { DatePlanning } from "../../../../client/src/features/otome-forge/shared/dates.js";
import type { ForgeStoryCancellation } from "@forge-kit/story-cancel-server.mjs";
import type { OtomeArt } from "./art/expressions.js";
import type { OtomeHaptics } from "./haptics.js";
import type { ImageClient } from "./art/image-client.js";
import type { BackgroundQueue } from "./background-queue.js";
import type { OtomeMemory } from "./memory/memory.js";
import type { RecallIndex } from "./memory/recall-index.js";
import { isLiId, isRunKey, runIdOf } from "./ids.js";
import type { OtomeStore } from "./store.js";
import type { CutoutClient } from "./art/cutout.js";
import type { FilmFiles } from "./art/film.js";

export class OtomeForgeError extends Error {
  /**
   * A `provider` failure's connection and reason (#2594), sent beside `code`. It is not enumerable: a logged error's
   * fields are copied into the log as they are, and only its message and stack go through the Engine's key scrubbing.
   */
  declare readonly provider?: OtomeProviderFailure;
  /** The job whose model refused or replied malformed (#2728, S/generation.ts), sent beside `code`. */
  declare job?: GenerationJob;

  constructor(
    readonly statusCode: number,
    message: string,
    readonly code?: OtomeErrorCode,
    provider?: OtomeProviderFailure,
    /** What was thrown underneath (a `provider` failure's Engine error), logged in its place by createHandle. */
    cause?: unknown,
  ) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "OtomeForgeError";
    if (provider) Object.defineProperty(this, "provider", { value: provider });
  }
}

// The errors many modules throw. A message used by one module stays with it.
export const runNotFound = () => new OtomeForgeError(404, "No such Otome Hearth story.", "not-found");
export const liNotFound = () => new OtomeForgeError(404, "No such love interest.", "not-found");
export const notFound = (what: string) => new OtomeForgeError(404, `No such ${what}.`, "not-found");
export const badRequest = (message: string) => new OtomeForgeError(400, message, "bad-request");
export const conflict = (message: string) => new OtomeForgeError(409, message, "conflict");
export const locked = (message: string) => new OtomeForgeError(409, message, "locked");
export const busy = (message: string) => new OtomeForgeError(409, message, "busy");
export const noConnection = () => new OtomeForgeError(503, "This world has no image connection.", "no-connection");
export const noJobConnection = (job: GenerationJob) =>
  new OtomeForgeError(503, `No connection is set for the ${job} job.`, "no-connection");

// Structural slices of Fastify: the host hands privileged routes a collector, and Otome uses only GET and POST
// (the kit's forgeTimeZoneRoutes wraps those two).
export interface OtomeRequest {
  params?: unknown;
  query?: unknown;
  body?: unknown;
  method?: string;
  url?: string;
}

export interface OtomeReply {
  status(code: number): OtomeReply;
  send(payload: unknown): OtomeReply;
}

export type RouteHandler = (request: OtomeRequest, reply: OtomeReply) => Promise<unknown>;

/**
 * Fastify route options, which the Engine's collector hands to app.route as they are. `logLevel: "silent"` drops the
 * Engine's own lines for the request (incoming request, request completed, an aborted client, Fastify's error line).
 */
export interface OtomeRouteOptions {
  logLevel: "silent";
}

export interface OtomeRouter {
  get(path: string, handler: RouteHandler): void;
  post(path: string, handler: RouteHandler): void;
  post(path: string, options: OtomeRouteOptions, handler: RouteHandler): void;
}

export interface OtomeLogger {
  error(error: unknown, message: string, ...args: unknown[]): void;
}

export type Handle = (run: (request: OtomeRequest) => Promise<unknown>) => RouteHandler;

/** What a route answers for `error`: an OtomeForgeError's status and { error, code }, else a 500 that hides it. */
export function errorReply(error: unknown): { status: number; body: OtomeErrorBody } {
  if (!(error instanceof OtomeForgeError)) {
    return { status: 500, body: { error: "Otome Hearth could not complete the request." } };
  }
  return {
    status: error.statusCode,
    body: error.code
      ? {
          error: error.message,
          code: error.code,
          ...(error.provider ? { provider: error.provider } : {}),
          ...(error.job ? { job: error.job } : {}),
        }
      : { error: error.message },
  };
}

/** Wraps route bodies so known failures reach the client as { error, code } and the rest are logged once. */
export function createHandle(logger: OtomeLogger): Handle {
  return (run) => async (request, reply) => {
    try {
      return await run(request);
    } catch (error) {
      if (!(error instanceof OtomeForgeError)) {
        logger.error(error, "Otome Hearth request failed: %s %s", request.method ?? "", request.url ?? "");
      } else if (error.provider) {
        logger.error(
          error.cause ?? error,
          "Otome Hearth request failed: %s %s (the %s job's connection %s)",
          request.method ?? "",
          request.url ?? "",
          error.provider.job,
          error.provider.connectionId,
        );
      }
      const { status, body } = errorReply(error);
      return reply.status(status).send(body);
    }
  };
}

/** The request body read through `schema` (unknown keys such as timeZone and debugMode are dropped), or a 400. */
export function parseBody<T>(schema: ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body ?? {});
  if (parsed.success) return parsed.data;
  const issues = parsed.error.issues
    .slice(0, 3)
    .map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`)
    .join("; ");
  throw badRequest(`Invalid request: ${issues}`);
}

/** What every route module's register function receives: `registerXRoutes(router, deps)`. */
export interface RouteDeps {
  runtime: CapabilityRuntimeHost;
  store: OtomeStore;
  handle: Handle;
  /** The loopback image client by default (art/paint.ts imagesOf); tests pass a fake. */
  images?: ImageClient;
  /** The loopback cut-out client by default (art/cutout.ts); tests pass a fake. */
  cutouts?: CutoutClient;
  /** #3169: the package's own folder (api.files), which holds the films of animated scenes (art/film.ts). */
  files?: FilmFiles;
  /** Private story memory (S/memory/memory.ts); without it prompts carry no recall. */
  memory?: OtomeMemory;
  /** Long-term recall's index (S/memory/recall-index.ts); without it nothing is indexed or recalled in detail. */
  recall?: RecallIndex;
  /** The run-scoped Cancel for story writes (forge-kit story-cancel-server). */
  cancellation?: ForgeStoryCancellation;
  /** Player invitations in progress or failed, until saved, cancelled, retried or deleted. */
  datePlans?: Map<string, DatePlanning>;
  hangoutPlans?: Map<string, BackgroundPlan & { inviteMessage?: string }>;
  /** #3107: the Story screen's route, repair, extra, bond and friend stories and the ending, planned the same way. */
  sideStories?: Map<string, SideStoryPlan>;
  /** The package's background lane (line packs); without it nothing is written in the background. */
  background?: BackgroundQueue;
  /**
   * The story's art (S/art/expressions.ts createOtomeArt): faces for each beat served, places and the CG for each
   * beat written, a replaced beat's CG released. Without it nothing is painted.
   */
  art?: OtomeArt;
  /** The toys, through the Engine's Intiface connection (S/haptics.ts); without it nothing is played. */
  haptics?: OtomeHaptics;
}

export type RegisterRoutes = (router: OtomeRouter, deps: RouteDeps) => void;

export function param(request: OtomeRequest, name: string): unknown {
  const params = request.params;
  return params && typeof params === "object" ? (params as Record<string, unknown>)[name] : undefined;
}

/** The `:run` param as its run key and run id R, or a 404 (a malformed key names no run). */
export function runParam(request: OtomeRequest): { runKey: string; runId: string } {
  const runKey = param(request, "run");
  if (!isRunKey(runKey)) throw runNotFound();
  return { runKey, runId: runIdOf(runKey) };
}

/** The `:li` param, or a 404. Whether the run has that LI is the route's check. */
export function liParam(request: OtomeRequest): string {
  const li = param(request, "li");
  if (!isLiId(li)) throw liNotFound();
  return li;
}

/**
 * `reviewImagePrompts` from the body (POST) or the query (GET): the player reviews image prompts before they are sent
 * (the Engine's reviewImagePromptsBeforeSend), so an automatic paint waits for the tap as with Ask before painting.
 */
export function reviewModeOf(request: OtomeRequest): boolean {
  const from = (source: unknown) =>
    source && typeof source === "object" ? (source as Record<string, unknown>).reviewImagePrompts : undefined;
  const value = from(request.body) ?? from(request.query);
  return value === true || value === "true";
}

/** `debugMode` from the body (POST) or the query (GET), as the client sends it on every request. */
export function debugModeOf(request: OtomeRequest): boolean {
  const from = (source: unknown) =>
    source && typeof source === "object" ? (source as Record<string, unknown>).debugMode : undefined;
  const value = from(request.body) ?? from(request.query);
  return value === true || value === "true";
}
