import { host } from "marinara:host";

const API_ROOT = "/memory-nag";

/**
 * The Engine's own API client (`__MARINARA_HOST__.api`). Every Memory Nag route sits behind the Engine's privileged
 * gate, and this client sends the admin access and CSRF headers that gate expects, the same way the Engine's own
 * requests do.
 */
const { api } = host.api as { api: { raw: (path: string, init?: RequestInit) => Promise<Response> } };

export async function memoryNagRequest<TResponse, TBody = unknown>(
  path: string,
  method = "GET",
  body?: TBody,
  signal?: AbortSignal,
): Promise<TResponse> {
  const response = await api.raw(`${API_ROOT}${path}`, {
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
    throw new Error(message || "Memory Nag request failed");
  }
  return response.json() as Promise<TResponse>;
}
