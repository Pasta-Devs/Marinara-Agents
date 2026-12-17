import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { runInNewContext } from "node:vm";
import { z } from "zod";
import { tryNoodleOperation } from "../packages/noodle/src/engine/packages/server/src/services/noodle/noodle-operation-lock.js";
import {
  HostFeatureUnavailableError,
  hostFeatureErrorBody,
  isHostFeatureUnavailableError,
  type HostWebRoute,
} from "../sources/host-runtime-overlay/packages/server/src/lib/host-runtime.js";

type Router = {
  routes: HostWebRoute[];
  get(path: string, handler: (request: { query: unknown; params: unknown }) => Promise<unknown>): void;
  post(path: string, handler: (request: { body: unknown }) => Promise<unknown>): void;
};

async function main() {
  const routes = readFileSync(
    new URL("../packages/noodle/src/engine/packages/server/src/routes/noodle.routes.ts", import.meta.url),
    "utf8",
  );
  const schema = routes.slice(
    routes.indexOf("const noodleGenerationRequestSchema ="),
    routes.indexOf("const noodleRescheduleRefreshSchema ="),
  );
  // The routes' Request/Response adapter and the /refresh route, run as written.
  const adapter = routes.slice(routes.indexOf("const fail ="), routes.indexOf("export function noodleRoutes("));
  const route = routes.slice(routes.indexOf('router.post("/refresh",'), routes.indexOf("\n  return router.routes;"));
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let settingsReads = 0;
  let generations = 0;
  let fail = false;
  const admissionHeaders: unknown[] = [];
  const loaded = runInNewContext(
    stripTypeScriptTypes(
      `${schema}\n${adapter}\nconst router = createRouter();\n${route}\n({ routes: router.routes, createRouter });`,
    ),
    {
      z,
      Response,
      URL,
      tryNoodleOperation,
      hostFeatureErrorBody,
      isHostFeatureUnavailableError,
      noodle: {
        getSettings: async () => {
          settingsReads++;
          await held;
          return { generationConnectionId: "connection" };
        },
      },
      connections: { getWithKey: async () => ({ id: "connection" }) },
      resolveImageCaptioningRuntime: async () => ({}),
      admissionModeForRequest: (headers: Record<string, string>) => {
        admissionHeaders.push(headers["x-marinara-automatic-generation"]);
        return "foreground";
      },
      normalizePromptTimeZone: () => "UTC",
      publicGeneration: {
        generate: async () => {
          generations++;
          if (fail) throw new Error("provider failed");
          return { ok: true, result: { bootstrap: {} } };
        },
      },
      isConnectionAdmissionFailure: () => false,
      getErrorMessage: (error: Error) => error.message,
    },
  ) as { routes: HostWebRoute[]; createRouter: () => Router };

  const [refresh] = loaded.routes;
  assert.equal(refresh?.method, "POST");
  assert.equal(refresh?.path, "/refresh");
  // The scheduler's runInternalRoute call sends this header and a JSON body.
  const post = () =>
    refresh!.handler(
      new Request("http://localhost/api/noodle/refresh", {
        method: "POST",
        headers: { "content-type": "application/json", "x-marinara-automatic-generation": "1" },
        body: JSON.stringify({ mode: "public" }),
      }),
      { params: {} },
    );

  const active = post();
  const duplicate = await post();
  assert.equal(duplicate.status, 409, "a concurrent refresh must fail before joining provider admission");
  assert.match(JSON.stringify(await duplicate.json()), /already running/);
  assert.equal(settingsReads, 1, "the second request must not start its own preflight");
  release();
  const first = await active;
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { bootstrap: {} });
  assert.equal(generations, 1);
  assert.deepEqual(admissionHeaders, ["1", "1"], "the automatic refresh header must reach connection admission");

  fail = true;
  const failed = await post();
  assert.equal(failed.status, 500);
  assert.deepEqual(await failed.json(), { error: "provider failed" });
  fail = false;
  const retry = await post();
  assert.equal(retry.status, 200, "a failed refresh must release the operation guard");
  assert.equal(generations, 3);

  const invalid = await refresh!.handler(
    new Request("http://localhost/api/noodle/refresh", { method: "POST", body: JSON.stringify({ mode: "private" }) }),
    { params: {} },
  );
  assert.equal(invalid.status, 400);

  // The adapter hands handlers the query and path parameters, sends a returned value as JSON and an undefined one as an
  // empty 200, and answers a missing host member with HTTP 501.
  const router = loaded.createRouter();
  router.get("/accounts/:id", async (request) => ({ query: request.query, params: request.params }));
  router.get("/nothing", async () => undefined);
  router.get("/old-engine", async () => {
    throw new HostFeatureUnavailableError("Image generation");
  });
  router.get("/broken", async () => {
    throw new Error("broken");
  });
  const [account, nothing, oldEngine, broken] = router.routes;
  const answered = await account!.handler(new Request("http://localhost/api/noodle/accounts/a1?accountId=b2"), {
    params: { id: "a1" },
  });
  assert.equal(answered.status, 200);
  assert.deepEqual(await answered.json(), { query: { accountId: "b2" }, params: { id: "a1" } });
  const empty = await nothing!.handler(new Request("http://localhost/api/noodle/nothing"), { params: {} });
  assert.equal(empty.status, 200);
  assert.equal(await empty.text(), "");
  const unavailable = await oldEngine!.handler(new Request("http://localhost/api/noodle/old-engine"), { params: {} });
  assert.equal(unavailable.status, 501);
  assert.deepEqual(await unavailable.json(), hostFeatureErrorBody(new HostFeatureUnavailableError("Image generation")));
  // A JSON body that does not parse is a 400 before the handler runs; text with another type still reaches it as text.
  const bodies: unknown[] = [];
  router.post("/body", async (request: { body: unknown }) => {
    bodies.push(request.body);
    return { ok: true };
  });
  const bodyRoute = router.routes.at(-1)!;
  const send = (body: string, type: string) =>
    bodyRoute.handler(
      new Request("http://localhost/api/noodle/body", { method: "POST", body, headers: { "content-type": type } }),
      { params: {} },
    );
  const malformed = await send("{nope", "application/json; charset=utf-8");
  assert.equal(malformed.status, 400);
  assert.deepEqual(await malformed.json(), { error: "Invalid JSON body" });
  assert.equal((await send("{nope", "application/vnd.api+json")).status, 400);
  assert.equal((await send("plain words", "text/plain")).status, 200);
  assert.deepEqual(bodies, ["plain words"], "a malformed JSON body must never reach the handler");
  // Any other error goes on to the Engine's error answer.
  await assert.rejects(
    async () => broken!.handler(new Request("http://localhost/api/noodle/broken"), { params: {} }),
    /broken/,
  );
  console.log("Noodle refresh concurrency and Request/Response route regressions passed.");
}

void main();
