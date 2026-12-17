// Long-Term Memory's routes on api.registerRoutes (Capability API 1.866), which takes standard Request and Response.
// The handlers keep the shape they had on Fastify: a request with its body parsed as JSON, its path parameters and
// query as records, and a reply whose status and headers apply to what the handler sends or returns. A request's
// `signal` aborts when the client goes away before the answer is sent.

export type LtmWebRoute = {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  bodyLimit?: number;
  handler(request: Request, context: { params: Record<string, string> }): Promise<Response>;
};

export type LtmRequest = {
  body: unknown;
  params: Record<string, string>;
  query: Record<string, string | string[]>;
  signal: AbortSignal;
};

export class LtmReply {
  statusCode = 200;
  readonly headers = new Headers();
  sent = false;
  payload: unknown;
  status(code: number) {
    this.statusCode = code;
    return this;
  }
  header(name: string, value: string) {
    this.headers.set(name, value);
    return this;
  }
  send(payload?: unknown) {
    this.sent = true;
    this.payload = payload;
    return this;
  }
}

type Handler = (request: LtmRequest, reply: LtmReply) => unknown;

/**
 * The body as Fastify passed it on: JSON parsed, other text as it is, no body as undefined. A JSON body that does not
 * parse is a 400, as Fastify answered before the handler ran.
 */
async function readBody(request: Request) {
  if (request.method === "GET" || request.method === "HEAD") return undefined;
  const text = await request.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    const isJson = /^application\/(?:[\w.-]+\+)?json\b/iu.test(request.headers.get("content-type") ?? "");
    return isJson ? Response.json({ error: "Invalid JSON body" }, { status: 400 }) : text;
  }
}

/** The query as Fastify parsed it: a key given once as its value, a repeated key as all its values in order. */
function readQuery(url: string) {
  const query: Record<string, string | string[]> = {};
  for (const [key, value] of new URL(url).searchParams) {
    const seen = query[key];
    query[key] = seen === undefined ? value : Array.isArray(seen) ? [...seen, value] : [seen, value];
  }
  return query;
}

/** What the handler sent or returned, as Fastify answered it: text as text, any other value as JSON. */
function answer(reply: LtmReply, value: unknown) {
  const headers = new Headers(reply.headers);
  if (value === undefined || reply.statusCode === 204 || reply.statusCode === 304)
    return new Response(null, { status: reply.statusCode, headers });
  if (!headers.has("content-type"))
    headers.set(
      "content-type",
      typeof value === "string" ? "text/plain; charset=utf-8" : "application/json; charset=utf-8",
    );
  return new Response(typeof value === "string" ? value : JSON.stringify(value), {
    status: reply.statusCode,
    headers,
  });
}

export function createLtmRouter() {
  const routes: LtmWebRoute[] = [];
  const add =
    (method: LtmWebRoute["method"]) =>
    (path: string, ...rest: [Handler] | [{ bodyLimit?: number }, Handler]) => {
      const [options, handler] = rest.length === 1 ? [{}, rest[0]] : rest;
      routes.push({
        method,
        path,
        ...(options.bodyLimit === undefined ? {} : { bodyLimit: options.bodyLimit }),
        async handler(request, { params }) {
          const reply = new LtmReply();
          const body = await readBody(request);
          if (body instanceof Response) return body;
          const value = await handler(
            {
              body,
              params,
              query: readQuery(request.url),
              signal: request.signal,
            },
            reply,
          );
          return answer(reply, reply.sent ? reply.payload : value);
        },
      });
    };
  return { routes, get: add("GET"), post: add("POST"), put: add("PUT"), patch: add("PATCH"), delete: add("DELETE") };
}

export type LtmRouter = ReturnType<typeof createLtmRouter>;
