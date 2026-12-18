// Slurp's routes run on the Engine's standard web routes since 0.7.0 (Capability API 1.868). Its handlers still answer
// through a Fastify-shaped reply, so this runs createSlpRouter's routes the way the Engine calls them and checks they
// answer as they did on Fastify: status, headers, body, pre-handlers, HTTP 501 for a missing host member, body limits,
// and the picture upload read from the standard request.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const overlay = join(repo, "sources/host-runtime-overlay/packages/server/src");
const slp = join(repo, "packages/slurp2/src/engine/packages/server/src/slp");

// The upload reader checks a picture with the Engine's utils/security.js; a PNG signature is enough here.
const stubDir = mkdtempSync(join(tmpdir(), "slurp2-web-routes-"));
writeFileSync(
  join(stubDir, "security.mjs"),
  [
    "export const isAllowedImageBuffer = (buffer) => (buffer[0] === 0x89 && buffer[1] === 0x50 ? { ext: 'png' } : null);",
    "export const safeFetch = async () => { throw new Error('no network in this test'); };",
  ].join("\n"),
);

// The build stacks the host overlay under lib/; the Engine's utils/security.js is replaced by the stub above.
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(pathToFileURL(slp).href)) {
      if (specifier.endsWith("/lib/host-runtime.js"))
        return { url: pathToFileURL(join(overlay, "lib/host-runtime.ts")).href, shortCircuit: true };
      if (specifier.endsWith("/lib/logger.js"))
        return { url: pathToFileURL(join(overlay, "lib/logger.ts")).href, shortCircuit: true };
      if (specifier.endsWith("/utils/security.js"))
        return { url: pathToFileURL(join(stubDir, "security.mjs")).href, shortCircuit: true };
    }
    if (specifier.startsWith(".") && context.parentURL) {
      const path = fileURLToPath(new URL(specifier, context.parentURL));
      if (path.endsWith(".js") && !existsSync(path) && existsSync(path.replace(/\.js$/u, ".ts")))
        return { url: pathToFileURL(path.replace(/\.js$/u, ".ts")).href, shortCircuit: true };
    }
    return next(specifier, context);
  },
});

type WebRoute = {
  method: string;
  path: string;
  bodyLimit?: number;
  handler(request: Request, context: { params: unknown; query?: unknown; body?: unknown }): Promise<unknown>;
};

async function main() {
  const host = await import(pathToFileURL(join(overlay, "lib/host-runtime.ts")).href);
  host.bindHostRuntime({
    logger: { debug() {}, info() {}, warn() {}, error() {}, debugOverride() {} },
    persistence: {},
  });
  const { createSlpRouter } = await import(pathToFileURL(join(slp, "base/host/slp-web-routes.ts")).href);
  const { readCreatorMultipart, sendCreatorMediaError, SLP_MEDIA_UPLOAD_BODY_LIMIT } = await import(
    pathToFileURL(join(slp, "base/host/slp-multipart.ts")).href
  );

  const db = { name: "db" };
  const router = createSlpRouter(db);
  assert.equal(router.db, db, "route files reach the database as app.db");
  const routes = router.routes as WebRoute[];
  const route = (method: string, path: string) => {
    const found = routes.find((candidate) => candidate.method === method && candidate.path === path);
    assert.ok(found, `${method} ${path} is collected`);
    return found;
  };
  // As the Engine calls a web route: the standard request, then the params, query and parsed body.
  const call = async (method: string, path: string, init: RequestInit = {}, context: Record<string, unknown> = {}) => {
    const answer = await route(method, path).handler(
      new Request(`http://marinara.local/api/slurp2${path}`, { method, ...init }),
      { params: {}, ...context },
    );
    assert.ok(answer instanceof Response, `${method} ${path} answers with a Response`);
    return answer;
  };

  // A returned value is JSON, with the request's parts as Fastify gave them.
  router.get("/echo/:id", async (req: { params: unknown; query: unknown; headers: Record<string, string> }) => ({
    params: req.params,
    query: req.query,
    header: req.headers["x-test"],
  }));
  let answer = await call(
    "GET",
    "/echo/:id",
    { headers: { "X-Test": "yes" } },
    { params: { id: "a1" }, query: { q: "1" } },
  );
  assert.equal(answer.status, 200);
  assert.equal(answer.headers.get("content-type"), "application/json; charset=utf-8");
  assert.deepEqual(await answer.json(), { params: { id: "a1" }, query: { q: "1" }, header: "yes" });
  answer = await call("GET", "/echo/:id", {}, { params: { id: "a1" } });
  assert.deepEqual((await answer.json()).query, {}, "no query is an empty one, as on Fastify");

  // code().send(), returned or not, and the statuses without a body.
  router.post("/created", async (_req: unknown, reply: any) => reply.code(201).send({ ok: true }));
  answer = await call("POST", "/created");
  assert.equal(answer.status, 201);
  assert.deepEqual(await answer.json(), { ok: true });
  router.delete("/gone", async (_req: unknown, reply: any) => {
    reply.code(204).send();
  });
  answer = await call("DELETE", "/gone");
  assert.equal(answer.status, 204);
  assert.equal(answer.body, null, "a 204 has no body");
  router.put("/first", async (_req: unknown, reply: any) => {
    reply.code(409).send({ error: "first" });
    reply.code(200).send({ error: "second" });
    return { error: "third" };
  });
  answer = await call("PUT", "/first");
  assert.equal(answer.status, 409, "the first answer is the one sent");
  assert.deepEqual(await answer.json(), { error: "first" });
  router.get("/empty", async () => undefined);
  answer = await call("GET", "/empty");
  assert.equal(answer.status, 200);
  assert.equal(await answer.text(), "", "undefined is an empty answer");
  router.get("/text", async (_req: unknown, reply: any) => reply.code(202).send("plain"));
  answer = await call("GET", "/text");
  assert.equal(answer.status, 202);
  assert.equal(answer.headers.get("content-type"), "text/plain; charset=utf-8");
  assert.equal(await answer.text(), "plain");
  router.get("/bytes", async (_req: unknown, reply: any) =>
    reply.header("cache-control", "no-store").send(Buffer.from([1, 2])),
  );
  answer = await call("GET", "/bytes");
  assert.equal(answer.headers.get("content-type"), "application/octet-stream");
  assert.equal(answer.headers.get("cache-control"), "no-store");
  assert.deepEqual([...new Uint8Array(await answer.arrayBuffer())], [1, 2]);
  router.get("/typed", async (_req: unknown, reply: any) => reply.type("image/webp").send(Buffer.from([3])));
  assert.equal((await call("GET", "/typed")).headers.get("content-type"), "image/webp", "a set type is kept");

  // A Response keeps its status and headers over the route's, and the route's other headers stay (backup download).
  router.get("/download", async (_req: unknown, reply: any) =>
    reply
      .header("content-disposition", 'attachment; filename="slurp.zip"')
      .header("cache-control", "public")
      .send(
        new Response("zip", {
          status: 206,
          headers: { "cache-control": "no-store", "content-type": "application/zip" },
        }),
      ),
  );
  answer = await call("GET", "/download");
  assert.equal(answer.status, 206);
  assert.equal(answer.headers.get("content-disposition"), 'attachment; filename="slurp.zip"');
  assert.equal(answer.headers.get("cache-control"), "no-store");
  assert.equal(answer.headers.get("content-type"), "application/zip");
  assert.equal(await answer.text(), "zip");
  router.get("/elsewhere", async (_req: unknown, reply: any) => reply.redirect("/api/slurp2/echo/a1"));
  answer = await call("GET", "/elsewhere");
  assert.equal(answer.status, 302);
  assert.equal(answer.headers.get("location"), "/api/slurp2/echo/a1");

  // A pre-handler that answers stops the route (the roleplay scene lock); one that does not lets it run.
  let ran = 0;
  router.post(
    "/locked",
    {
      preHandler: [
        async () => undefined,
        async (_req: unknown, reply: any) => {
          reply.code(409).send({ error: "locked" });
        },
      ],
    },
    async () => {
      ran += 1;
      return { ok: true };
    },
  );
  answer = await call("POST", "/locked");
  assert.equal(answer.status, 409);
  assert.deepEqual(await answer.json(), { error: "locked" });
  assert.equal(ran, 0, "the route does not run after its pre-handler answered");
  router.post("/open", { preHandler: async () => undefined }, async () => {
    ran += 1;
    return { ok: true };
  });
  assert.equal((await call("POST", "/open")).status, 200);
  assert.equal(ran, 1);

  // A missing host member answers 501 as withHostFeatureErrors did; any other error goes to the Engine.
  router.get("/newer", async () => {
    throw new host.HostFeatureUnavailableError("Slurp scenes");
  });
  answer = await call("GET", "/newer");
  assert.equal(answer.status, 501);
  assert.deepEqual(await answer.json(), {
    error: "Slurp scenes needs a newer Marinara Engine.",
    code: "host_feature_unavailable",
    feature: "Slurp scenes",
  });
  router.get("/broken", async () => {
    throw new Error("broken");
  });
  await assert.rejects(
    route("GET", "/broken").handler(new Request("http://marinara.local/"), { params: {} }),
    /broken/u,
  );

  // Body limits reach the Engine only where a route sets one.
  router.post("/restore", { bodyLimit: 2 * 1024 ** 3 }, async () => ({ ok: true }));
  assert.equal(route("POST", "/restore").bodyLimit, 2 * 1024 ** 3);
  assert.equal("bodyLimit" in route("POST", "/created"), false);

  // ── The picture upload, read from the standard request ──
  router.post("/upload", { bodyLimit: SLP_MEDIA_UPLOAD_BODY_LIMIT }, async (req: unknown, reply: any) => {
    try {
      const { payload, media } = await readCreatorMultipart(req);
      return { payload, bytes: media.buffer.length, extension: media.extension };
    } catch (error) {
      return sendCreatorMediaError(reply, error);
    }
  });
  assert.equal(route("POST", "/upload").bodyLimit, 21 * 1024 * 1024, "a 20 MB picture and its form fit");
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  const form = (files: Array<[string, Blob]>, payload: string | null = JSON.stringify({ caption: "hi" })) => {
    const data = new FormData();
    if (payload !== null) data.set("payload", payload);
    for (const [name, file] of files) data.append(name, file, "picture");
    return data;
  };
  const upload = async (body: BodyInit, headers?: HeadersInit) => {
    const response = await call("POST", "/upload", { body, headers, duplex: "half" } as RequestInit);
    return { status: response.status, body: await response.json() };
  };
  assert.deepEqual(await upload(form([["file", new Blob([png])]])), {
    status: 200,
    body: { payload: { caption: "hi" }, bytes: png.length, extension: "png" },
  });
  assert.deepEqual(await upload(form([["file", new Blob(["not a picture"])]])), {
    status: 400,
    body: {
      error:
        "That file is not a PNG, JPEG, WebP, GIF or AVIF image. Its contents are read to decide, so renaming it does not help.",
    },
  });
  for (const files of [
    [
      ["file", new Blob([png])],
      ["file", new Blob([png])],
    ],
    [["other", new Blob([png])]],
    [],
  ] as Array<Array<[string, Blob]>>) {
    assert.deepEqual(await upload(form(files)), {
      status: 400,
      body: { error: "Upload one image in the file field." },
    });
  }
  assert.deepEqual(await upload(form([["file", new Blob([png])]], null)), {
    status: 400,
    body: { error: "The image request payload is required." },
  });
  assert.deepEqual(await upload(form([["file", new Blob([png])]], "{")), {
    status: 400,
    body: { error: "The image request payload is invalid." },
  });
  const tooLarge = new Uint8Array(20 * 1024 * 1024 + 1);
  tooLarge.set(png);
  assert.deepEqual(await upload(form([["file", new Blob([tooLarge])]])), {
    status: 413,
    body: { error: "Slurp image is too large." },
  });
  // Past the route's limit the Engine stops the stream with a 413 error; the upload answers as before.
  const boundary = "slurp-boundary";
  const stopped = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(
        new TextEncoder().encode(
          `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\nContent-Type: image/png\r\n\r\n`,
        ),
      );
      controller.error(Object.assign(new Error("Request body is too large"), { statusCode: 413 }));
    },
  });
  assert.deepEqual(await upload(stopped, { "content-type": `multipart/form-data; boundary=${boundary}` }), {
    status: 413,
    body: { error: "Slurp image is too large." },
  });
  assert.deepEqual(await upload("not a form", { "content-type": `multipart/form-data; boundary=${boundary}` }), {
    status: 400,
    body: { error: "Failed to read the uploaded image." },
  });
}

void main()
  .then(() => console.log("slurp2 web routes regression passed"))
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => rmSync(stubDir, { recursive: true, force: true }));
