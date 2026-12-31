// Otome Hearth: requests to the package's routes, through the Engine's own API client
// Every request carries `timeZone` and `debugMode` (in the query for GET, in the body for POST), so the server can work
// out the player's local day and log prompts in debug mode. Every request also says when the player reviews image
// prompts before they are sent, so the paints a story write (or a read of the run, #2044's stickers) starts wait for
// the tap instead. A failed route answers
// `{error, code?}`: the client shows the localized message for `code`; `error` is English text for logs, shown here
// only in debug mode. A `provider` failure (#2594) also names the connection that failed and gives the provider's own
// reason, which the player always reads.
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError } from "../../lib/api-client";
import { useConnectionNames } from "./hooks/use-engine-resources";
import { useOtomeProps } from "./props";
import type { GenerationJob, OtomeErrorBody, OtomeErrorCode, OtomeProviderFailure } from "./shared/api-types";

const ROUTE_PREFIX = "/otome-forge";

export interface RequestContext {
  timeZone: string;
  debugMode: boolean;
  /** The Engine's reviewImagePromptsBeforeSend: sent only when on. */
  reviewImagePrompts?: boolean;
}

export type QueryValues = Record<string, string | number | boolean | null | undefined>;
export type RequestBody = Record<string, unknown>;

export function otomeGet<T>(context: RequestContext, path: string, query: QueryValues = {}, init?: RequestInit) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value !== undefined && value !== null) params.set(name, String(value));
  }
  params.set("timeZone", context.timeZone);
  params.set("debugMode", String(context.debugMode));
  if (context.reviewImagePrompts) params.set("reviewImagePrompts", "true");
  return api.get<T>(`${ROUTE_PREFIX}${path}?${params.toString()}`, init);
}

export function otomePost<T>(context: RequestContext, path: string, body: RequestBody = {}, init?: RequestInit) {
  return api.post<T>(
    `${ROUTE_PREFIX}${path}`,
    {
      ...body,
      timeZone: context.timeZone,
      debugMode: context.debugMode,
      ...(context.reviewImagePrompts ? { reviewImagePrompts: true } : {}),
    },
    init,
  );
}

/** Every code the server sends, each with its message: a new code fails the typecheck until it has one. */
const ERROR_MESSAGE_KEYS: Record<OtomeErrorCode, string> = {
  "bad-request": "ui.otomeForge.errors.badRequest",
  "age-gate": "ui.otomeForge.errors.ageGate",
  "not-found": "ui.otomeForge.errors.notFound",
  conflict: "ui.otomeForge.errors.conflict",
  busy: "ui.otomeForge.errors.busy",
  locked: "ui.otomeForge.errors.locked",
  insufficient: "ui.otomeForge.errors.insufficient",
  declined: "ui.otomeForge.errors.declined",
  "bad-format": "ui.otomeForge.errors.badFormat",
  "no-connection": "ui.otomeForge.errors.noConnection",
  capacity: "ui.otomeForge.errors.capacity",
  "no-embeddings": "ui.otomeForge.errors.noEmbeddings",
  "needs-answer": "ui.otomeForge.errors.needsAnswer",
  provider: "ui.otomeForge.errors.provider",
};

/** #2594: each job's connection by its label in Settings → Connections, and the image and video ones by Images & videos'. */
const CONNECTION_LABEL_KEYS: Record<OtomeProviderFailure["job"], string> = {
  narration: "ui.otomeForge.setup.connectionNarration",
  structured: "ui.otomeForge.setup.connectionStructured",
  chat: "ui.otomeForge.setup.connectionChat",
  compress: "ui.otomeForge.setup.connectionCompress",
  imagePrompts: "ui.otomeForge.setup.connectionImagePrompts",
  videoPrompts: "ui.otomeForge.setup.connectionVideoPrompts",
  sex: "ui.otomeForge.setup.connectionSex",
  image: "ui.otomeForge.errors.providerImageConnection",
  video: "ui.otomeForge.errors.providerVideoConnection",
};

type Translate = (key: string, values?: Record<string, string>) => string;

/**
 * #2728: the job whose connection a failed model call used (a `declined` or `bad-format` reply's `job`, a `provider`
 * failure's own), or null when the route named none.
 */
export function otomeErrorJob(error: unknown): GenerationJob | null {
  if (!(error instanceof ApiError)) return null;
  const payload = (error.payload ?? {}) as { job?: unknown; provider?: { job?: unknown } };
  const job = payload.job ?? payload.provider?.job;
  if (job === "image" || job === "video") return null;
  return typeof job === "string" && Object.prototype.hasOwnProperty.call(CONNECTION_LABEL_KEYS, job)
    ? (job as GenerationJob)
    : null;
}

/** A `provider` failure's details as the route sent them, or null when they are not in that shape. */
function providerFailureOf(value: unknown): OtomeProviderFailure | null {
  if (!value || typeof value !== "object") return null;
  const { job, connectionId, reason } = value as Record<string, unknown>;
  return typeof job === "string" &&
    Object.prototype.hasOwnProperty.call(CONNECTION_LABEL_KEYS, job) &&
    typeof connectionId === "string" &&
    typeof reason === "string"
    ? { job: job as OtomeProviderFailure["job"], connectionId, reason }
    : null;
}

/**
 * #2594: the connection that failed, by its Settings label and (when the connection list is loaded) its name, and the
 * provider's reason.
 */
function providerMessage(
  translate: Translate,
  failure: OtomeProviderFailure,
  connectionName?: (id: string) => string | null,
): string {
  const connection = translate(CONNECTION_LABEL_KEYS[failure.job]);
  const name = connectionName?.(failure.connectionId);
  return name
    ? translate("ui.otomeForge.errors.providerNamed", { connection, name, reason: failure.reason })
    : translate("ui.otomeForge.errors.providerFailed", { connection, reason: failure.reason });
}

function isErrorCode(value: unknown): value is OtomeErrorCode {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(ERROR_MESSAGE_KEYS, value);
}

/**
 * The message for a failed forge step's stored `error`: its route code's, "stopped" after a restart, or the generic
 * one. Each key is a literal, so the locale validator sees it.
 */
export function forgeStepErrorKey(error: string | undefined): string {
  if (isErrorCode(error)) return ERROR_MESSAGE_KEYS[error];
  return error === "stopped" ? "ui.otomeForge.setup.forgeStepStopped" : "ui.otomeForge.errors.unknown";
}

/** #2982: a failure the server kept (StoryView.plan), as the error its route would have thrown here. */
export const routeError = (status: number, body: OtomeErrorBody) => new ApiError(status, body.error, body);

/** The route's error code, or null for a failure without one (network, host gate, a route that threw). */
export function otomeErrorCode(error: unknown): OtomeErrorCode | null {
  if (!(error instanceof ApiError)) return null;
  const payload = error.payload;
  const code = payload && typeof payload === "object" ? (payload as { code?: unknown }).code : undefined;
  return isErrorCode(code) ? code : null;
}

export function otomeErrorMessage(
  translate: Translate,
  error: unknown,
  options: { debugMode?: boolean; fallbackKey?: string; connectionName?: (id: string) => string | null } = {},
): string {
  const code = otomeErrorCode(error);
  // #2594: the reason is the message itself, in debug mode or not.
  const failure =
    code === "provider" && error instanceof ApiError
      ? providerFailureOf((error.payload as { provider?: unknown } | undefined)?.provider)
      : null;
  if (failure) return providerMessage(translate, failure, options.connectionName);
  const message = code
    ? translate(ERROR_MESSAGE_KEYS[code])
    : error instanceof ApiError && error.status === 403
      ? // The Engine's privileged gate: no admin access from this device.
        translate("ui.otomeForge.errors.adminAccess")
      : translate(options.fallbackKey ?? "ui.otomeForge.errors.unknown");
  const detail = error instanceof Error ? error.message.trim() : "";
  return options.debugMode && detail ? `${message} (${detail})` : message;
}

/**
 * `get`, `post`, `errorMessage` and `stepErrorMessage`, bound to the current host props. A `provider` failure names its
 * connection once the connection list has loaded (OtomeForgeView keeps it loaded): its arrival binds them again and
 * renders the caller again, so a failure kept as it was thrown (never as its message) gains the name.
 */
export function useOtomeApi() {
  const { timeZone, debugMode, reviewImagePromptsBeforeSend } = useOtomeProps();
  const { t } = useTranslation();
  const names = useConnectionNames();
  return useMemo(() => {
    const context: RequestContext = { timeZone, debugMode, reviewImagePrompts: reviewImagePromptsBeforeSend };
    const translate: Translate = (key, values) => t(key, values);
    const connectionName = (id: string) => (names && Object.hasOwn(names, id) ? names[id]! : null);
    return {
      get: <T>(path: string, query?: QueryValues, init?: RequestInit) => otomeGet<T>(context, path, query, init),
      post: <T>(path: string, body?: RequestBody, init?: RequestInit) => otomePost<T>(context, path, body, init),
      saveImageAppearance: (runKey: string, li: string, identityLine: string) =>
        otomePost<{ identityLine: string }>(
          context,
          `/runs/${encodeURIComponent(runKey)}/lis/${encodeURIComponent(li)}/appearance`,
          { identityLine },
        ),
      errorMessage: (error: unknown, fallbackKey?: string) =>
        otomeErrorMessage(translate, error, { debugMode, fallbackKey, connectionName }),
      /** A stored failure's message: its code's (forgeStepErrorKey), or a provider failure's with its reason. */
      stepErrorMessage: (error: string | undefined, provider?: OtomeProviderFailure) =>
        error === "provider" && provider
          ? providerMessage(translate, provider, connectionName)
          : t(forgeStepErrorKey(error)),
    };
  }, [debugMode, names, reviewImagePromptsBeforeSend, t, timeZone]);
}
