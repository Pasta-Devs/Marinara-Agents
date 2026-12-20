import type { DB } from "../../../db/connection.js";
import {
  hostFeatureErrorBody,
  isHostFeatureUnavailableError,
  type HostResponseRoute,
  type HostWebRoute,
} from "../../../lib/host-runtime.js";
import { logger } from "../../../lib/logger.js";

/** What a Slurp route handler reads: the parts of the request Fastify gave it, and the standard Request itself. */
export interface SlpRequest {
  params: unknown;
  query: unknown;
  /** A JSON body parsed, or a text body; undefined for a form, an archive or any other body (read those from `web`). */
  body: unknown;
  /** Names in lower case. */
  headers: Record<string, string>;
  method: string;
  /** New for every request. */
  id: string;
  log: typeof logger;
  web: Request;
}

/** Statuses whose answer has no body. */
const NO_BODY = new Set([101, 103, 204, 205, 304]);

/**
 * The answer a Slurp route builds the way it did on Fastify: `code`, `header`, then `send`. `send` takes what Fastify's
 * did, sends it the same way (an object as JSON, a string as text, bytes as bytes, a Response with the headers already
 * set) and keeps the first answer.
 */
export class SlpReply {
  statusCode = 200;
  private readonly headers = new Headers();
  private answer: Response | null = null;

  constructor(readonly request: SlpRequest) {}

  get sent(): boolean {
    return this.answer !== null;
  }

  /** The answer `send` made; null until the route sends one. */
  get response(): Response | null {
    return this.answer;
  }

  code(status: number): this {
    this.statusCode = status;
    return this;
  }

  header(name: string, value: string): this {
    this.headers.set(name, value);
    return this;
  }

  getHeader(name: string): string | undefined {
    return this.headers.get(name) ?? undefined;
  }

  removeHeader(name: string): this {
    this.headers.delete(name);
    return this;
  }

  type(contentType: string): this {
    return this.header("content-type", contentType);
  }

  redirect(url: string): this {
    return this.header("location", url).code(302).send();
  }

  send(payload?: unknown): this {
    if (this.answer) return this;
    if (payload instanceof Response) {
      // As Fastify sends a Response: its status and headers over the ones the route set.
      for (const [name, value] of payload.headers) this.headers.set(name, value);
      this.answer = new Response(payload.body, { status: payload.status, headers: this.headers });
      return this;
    }
    let body: BodyInit | null = null;
    let type = "application/json; charset=utf-8";
    if (payload instanceof Uint8Array) [body, type] = [payload as BodyInit, "application/octet-stream"];
    else if (typeof payload === "string") [body, type] = [payload, "text/plain; charset=utf-8"];
    else if (payload !== undefined) body = JSON.stringify(payload);
    if (body !== null && !this.headers.has("content-type")) this.headers.set("content-type", type);
    this.answer = new Response(NO_BODY.has(this.statusCode) ? null : body, {
      status: this.statusCode,
      headers: this.headers,
    });
    return this;
  }
}

type SlpHandler = (req: SlpRequest, reply: SlpReply) => unknown;
type SlpRouteOptions = { bodyLimit?: number; preHandler?: SlpHandler | SlpHandler[] };
type AddRoute = {
  (path: string, handler: SlpHandler): void;
  (path: string, options: SlpRouteOptions, handler: SlpHandler): void;
};

/** Where Slurp's route files add their routes, written as they were for Fastify. */
export interface SlpRouter {
  db: DB;
  log: typeof logger;
  get: AddRoute;
  post: AddRoute;
  put: AddRoute;
  patch: AddRoute;
  delete: AddRoute;
}

/**
 * Collects Slurp's routes for api.registerRoutes (Capability API 1.868). Each handler gets a request and a reply shaped
 * like the Fastify ones it was written for; a returned value is sent as Fastify sent it, and a missing host member
 * answers HTTP 501, as the Fastify routes did.
 *
 * ponytail: the about 320 handlers keep Fastify's `reply.code(n).send(x)` instead of returning a Response each, so
 * this file holds the small part of Fastify's reply they use. Rewrite a route file to return Responses and values,
 * then drop SlpReply once none uses it.
 */
export function createSlpRouter(db: DB): SlpRouter & { routes: HostResponseRoute[] } {
  const routes: HostResponseRoute[] = [];
  const add =
    (method: HostWebRoute["method"]): AddRoute =>
    (path: string, optionsOrHandler: SlpRouteOptions | SlpHandler, routeHandler?: SlpHandler) => {
      const options = typeof optionsOrHandler === "function" ? {} : optionsOrHandler;
      const handler = typeof optionsOrHandler === "function" ? optionsOrHandler : routeHandler!;
      const preHandlers = [options.preHandler ?? []].flat();
      routes.push({
        method,
        path,
        ...(options.bodyLimit === undefined ? {} : { bodyLimit: options.bodyLimit }),
        async handler(web, { params, query, body }) {
          const req: SlpRequest = {
            params,
            query: query ?? {},
            body,
            headers: Object.fromEntries(web.headers),
            method: web.method,
            id: globalThis.crypto.randomUUID(),
            log: logger,
            web,
          };
          const reply = new SlpReply(req);
          try {
            for (const preHandler of preHandlers) {
              await preHandler(req, reply);
              if (reply.sent) return reply.response!;
            }
            const answer = await handler(req, reply);
            // As Fastify did: a returned value is sent with the status and headers the route set, undefined as empty.
            if (!reply.sent) reply.send(answer === reply ? undefined : answer);
            return reply.response!;
          } catch (error) {
            if (isHostFeatureUnavailableError(error))
              return Response.json(hostFeatureErrorBody(error), { status: 501 });
            throw error;
          }
        },
      });
    };
  return {
    db,
    log: logger,
    routes,
    get: add("GET"),
    post: add("POST"),
    put: add("PUT"),
    patch: add("PATCH"),
    delete: add("DELETE"),
  };
}
