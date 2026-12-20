import { host } from "marinara:host";

/** The Engine's own API client, which adds the admin access and CSRF headers its privileged gate expects. */
const { api } = host.api as { api: { raw: (path: string, init?: RequestInit) => Promise<Response> } };

export function saucelingsRequest<TResponse, TBody = unknown>(
  path: string,
  method = "GET",
  body?: TBody,
  signal?: AbortSignal,
): Promise<TResponse> {
  return marinaraRequest<TResponse, TBody>(`/saucelings${path}`, method, body, signal);
}

/** A request to an Engine route under `/api`, given without that prefix. */
export async function marinaraRequest<TResponse, TBody = unknown>(
  path: string,
  method = "GET",
  body?: TBody,
  signal?: AbortSignal,
): Promise<TResponse> {
  const response = await api.raw(path, {
    method,
    signal,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: unknown; message?: unknown } | null;
    const message =
      typeof payload?.error === "string"
        ? payload.error
        : typeof payload?.message === "string"
          ? payload.message
          : response.statusText;
    throw Object.assign(new Error(message || "Saucelings request failed"), { status: response.status });
  }
  return response.json() as Promise<TResponse>;
}

/** A request error in plain words: a failure the player can't read (no answer, a timeout, the Engine's own 500, a
 *  route that isn't there until a restart) gets a sentence, with the original kept as `details`. A message the
 *  server already wrote as a sentence is shown as it is. */
export function friendlyError(err: unknown, t: (key: string) => string): { message: string; details: string | null } {
  const raw = err instanceof Error ? err.message : "";
  const status = (err as { status?: unknown } | null)?.status;
  const name = err instanceof Error ? err.name : "";
  const key =
    name === "AbortError" || name === "TimeoutError"
      ? "saucelings.error.timeout"
      : err instanceof TypeError && status === undefined && /fetch|network|load failed/i.test(raw)
        ? "saucelings.error.network"
        : status === 502
          ? "saucelings.error.writing"
          : status === 404 && raw === "Not Found"
            ? "saucelings.error.restart"
            : typeof status === "number" && status >= 500 && (!raw || /^internal server error$/i.test(raw))
              ? "saucelings.error.engine"
              : null;
  if (key) return { message: t(key), details: raw || null };
  return { message: raw || t("saucelings.error.request"), details: null };
}

export function packageAssetUrl(packageId = "saucelings", assetPath: string, packageVersion?: string | null): string {
  const base = `/api/capability-packages/${encodeURIComponent(packageId)}/assets/${assetPath}`;
  return packageVersion ? `${base}?v=${encodeURIComponent(packageVersion)}` : base;
}
