import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmod, mkdir, mkdtemp, readdir, readFile, realpath, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ltmPackageFiles, ltmStoreRoot } from "./long-term-memory-package-files.ts";
import { runRegressionToCompletion } from "./regression-helpers.ts";

export type RouteScenario = "all" | "imports" | "scope-identity" | "backup";

// Every route the package registers, so a change to the route files cannot add, drop or rename one unnoticed.
const EXPECTED_ROUTES = [
  "DELETE /api/long-term-memory/data",
  "DELETE /api/long-term-memory/debug-log",
  "DELETE /api/long-term-memory/drafts/:id",
  "DELETE /api/long-term-memory/notes/:id",
  "DELETE /api/long-term-memory/notes/:id/scope",
  "DELETE /api/long-term-memory/notes/:id/scope/current-chat",
  "DELETE /api/long-term-memory/rejected-suggestions",
  "DELETE /api/long-term-memory/rejected-suggestions/:id",
  "GET /api/long-term-memory/backup/export",
  "GET /api/long-term-memory/branch-hidden-tail/:chatId",
  "GET /api/long-term-memory/branch-memories/:chatId",
  "GET /api/long-term-memory/chat-memories/:chatId",
  "GET /api/long-term-memory/debug-log",
  "GET /api/long-term-memory/debug-log/export",
  "GET /api/long-term-memory/drafts",
  "GET /api/long-term-memory/drafts/pending-count",
  "GET /api/long-term-memory/drafts/review",
  "GET /api/long-term-memory/events",
  "GET /api/long-term-memory/extraction-settings",
  "GET /api/long-term-memory/hand-hidden-messages/:chatId",
  "GET /api/long-term-memory/integrity",
  "GET /api/long-term-memory/last-injection/:chatId",
  "GET /api/long-term-memory/links/scope",
  "GET /api/long-term-memory/local-characters",
  "GET /api/long-term-memory/notes",
  "GET /api/long-term-memory/notes/:id",
  "GET /api/long-term-memory/notes/:id/derived",
  "GET /api/long-term-memory/notes/:id/story-date",
  "GET /api/long-term-memory/notes/story-timeline",
  "GET /api/long-term-memory/people/scope",
  "GET /api/long-term-memory/rejected-suggestions",
  "GET /api/long-term-memory/scope-targets",
  "GET /api/long-term-memory/settings",
  "GET /api/long-term-memory/settings/package-readers",
  "GET /api/long-term-memory/status",
  "GET /api/long-term-memory/story-dates/scope",
  "GET /api/long-term-memory/tidy/scope",
  "PATCH /api/long-term-memory/notes/:id",
  "POST /api/long-term-memory/backup/import",
  "POST /api/long-term-memory/backup/preview",
  "POST /api/long-term-memory/chat-memories/:chatId/retry",
  "POST /api/long-term-memory/drafts/:id/accept",
  "POST /api/long-term-memory/drafts/:id/preflight",
  "POST /api/long-term-memory/drafts/:id/skip",
  "POST /api/long-term-memory/fork-repair/apply",
  "POST /api/long-term-memory/fork-repair/preview",
  "POST /api/long-term-memory/identity-repair/apply",
  "POST /api/long-term-memory/identity-repair/preview",
  "POST /api/long-term-memory/import/lorebooks/preview",
  "POST /api/long-term-memory/import/preview",
  "POST /api/long-term-memory/import/source-details",
  "POST /api/long-term-memory/import/source-notes",
  "POST /api/long-term-memory/import/source-visibility",
  "POST /api/long-term-memory/links/apply",
  "POST /api/long-term-memory/links/preview",
  "POST /api/long-term-memory/notes",
  "POST /api/long-term-memory/notes/:id/extract",
  "POST /api/long-term-memory/notes/:id/scope/apply-to-derived",
  "POST /api/long-term-memory/notes/:id/sections/rename",
  "POST /api/long-term-memory/notes/:id/sections/rename-preview",
  "POST /api/long-term-memory/notes/batch",
  "POST /api/long-term-memory/notes/permanent-delete",
  "POST /api/long-term-memory/notes/transfer",
  "POST /api/long-term-memory/notes/transfer-preview",
  "POST /api/long-term-memory/people/apply",
  "POST /api/long-term-memory/people/preview",
  "POST /api/long-term-memory/rebuild",
  "POST /api/long-term-memory/rejected-suggestions/:id/resolve-identity",
  "POST /api/long-term-memory/repair",
  "POST /api/long-term-memory/search",
  "POST /api/long-term-memory/settings/reset",
  "POST /api/long-term-memory/settings/try",
  "POST /api/long-term-memory/story-dates/apply",
  "POST /api/long-term-memory/story-dates/preview",
  "POST /api/long-term-memory/tidy-sections/apply",
  "POST /api/long-term-memory/tidy-sections/preview",
  "POST /api/long-term-memory/tidy/apply",
  "POST /api/long-term-memory/tidy/preview",
  "PUT /api/long-term-memory/extraction-settings",
  "PUT /api/long-term-memory/settings",
];

async function main(routeScenario: RouteScenario) {
  if (routeScenario === "all") {
    // The router hands handlers what Fastify did: a repeated query key as all its values, and a JSON body that does
    // not parse answered with 400 before the handler runs.
    const { createLtmRouter } =
      await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/routes/router.ts");
    const router = createLtmRouter();
    const bodies: unknown[] = [];
    router.get("/echo", async (request) => request.query);
    router.post("/echo", async (request) => {
      bodies.push(request.body);
      return { ok: true };
    });
    const [echoQuery, echoBody] = router.routes;
    const query = await echoQuery!.handler(
      new Request("http://localhost/echo?scopeChatIds=chat-a&scopeChatIds=chat-b&one=1"),
      { params: {} },
    );
    assert.deepEqual(await query.json(), { scopeChatIds: ["chat-a", "chat-b"], one: "1" });
    const post = (body: string, type: string) =>
      echoBody!.handler(
        new Request("http://localhost/echo", { method: "POST", body, headers: { "content-type": type } }),
        { params: {} },
      );
    const malformed = await post("{nope", "application/json");
    assert.equal(malformed.status, 400);
    assert.deepEqual(await malformed.json(), { error: "Invalid JSON body" });
    assert.equal((await post("plain words", "text/plain")).status, 200);
    assert.deepEqual(bodies, ["plain words"], "a malformed JSON body must never reach the handler");
  }
  const engineRoot =
    process.env.MARINARA_ENGINE_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "../../Marinara-Engine");
  const Fastify = (
    await import(pathToFileURL(join(engineRoot, "packages/server/node_modules/fastify/fastify.js")).href)
  ).default;
  const { registerCapabilityWebRoutes } = await import(
    pathToFileURL(
      join(engineRoot, "packages/server/src/services/capability-packages/capability-route-registration.service.ts"),
    ).href
  );
  const { errorHandler } = await import(
    pathToFileURL(join(engineRoot, "packages/server/src/middleware/error-handler.ts")).href
  );
  const { activate } =
    await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/server-entry.ts");
  const { LongTermMemoryStorage } =
    await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/persistence/storage.ts");
  const { LongTermMemoryDraftStore } =
    await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/drafts/draft-store.ts");
  const {
    ltmDraftNoteInputSchema,
    ltmDraftPreflightResponseSchema,
    ltmExtractionDraftSchema,
    ltmExtractionSettingsPatchSchema,
    ltmExtractionSettingsSchema,
  } =
    await import("../packages/long-term-memory/src/engine/packages/shared/src/features/agents/long-term-memory/schema.ts");
  const { addRejectedSuggestions, readAllRejectedSuggestions, listRejectedSuggestions } =
    await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/drafts/rejected-suggestions.ts");
  const { extractionFingerprintForLtmSourceNote, sourceHashForLtmSourceNote, textHashForLtmSourceMaterial } =
    await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/extraction/source-hash.ts");
  const { buildTrustedLtmSubjectCatalog, loadTrustedLtmSubjectCatalog } =
    await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/identity/subject-catalog.ts");
  const { prepareLtmSubjectIdentityContext } =
    await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/identity/subject-identity.ts");
  const { compileEvidenceUnitExtraction } =
    await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/extraction/evidence-unit-extraction.ts");
  const { longTermMemoryAttemptPath, longTermMemoryInjectionReceiptPath, recordLongTermMemoryZeroMatch } =
    await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/recall/usage.ts");
  const { prepareGenerationLongTermMemory } =
    await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/recall/generation-injection.ts");
  const { createLtmRecallService } =
    await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/services/recall.ts");
  const { packageAccess } =
    await import("../packages/long-term-memory/src/engine/packages/shared/src/features/agents/long-term-memory/schema.ts");
  const app = Fastify();
  const registeredRoutes: string[] = [];
  app.addHook("onRoute", (route: { method: string | string[]; url: string }) => {
    for (const method of [route.method].flat())
      if (method !== "HEAD" && route.url.startsWith("/api/long-term-memory/"))
        registeredRoutes.push(`${method} ${route.url}`);
  });
  app.setErrorHandler((error: any, request: any, reply: any) => {
    if (error && (error.name === "ZodError" || Array.isArray(error.issues) || Array.isArray(error.errors))) {
      return reply.status(400).send({
        error: error.message ?? "Validation Error",
        code: "ltm_invalid_request",
      });
    }
    return errorHandler(error, request, reply);
  });
  // The package keeps its memory in the long-term-memory folder of its own folder (api.files) and keys its locks and
  // caches by that relative path resolved against the working folder. The test reaches the same folder by its full
  // path, so it works from the package's folder (the real path: macOS's temporary folder is behind a link).
  const dataDir = await realpath(await mkdtemp(join(tmpdir(), "marinara-ltm-routes-")));
  const ltmStore = ltmStoreRoot(dataDir);
  await mkdir(ltmStore, { recursive: true });
  const testCwd = process.cwd();
  const packageManifest = JSON.parse(
    await readFile(join(dirname(fileURLToPath(import.meta.url)), "../packages/long-term-memory/manifest.json"), "utf8"),
  );
  const installed = {
    id: "long-term-memory",
    version: packageManifest.version,
    installedAt: "2026-07-17T00:00:00.000Z",
    status: "active",
    error: null,
    readiness: "pending",
    readinessError: null,
    legacy: false,
    manifest: packageManifest,
  };
  const previousSecret = process.env.ADMIN_SECRET;
  const previousRequireSecret = process.env.MARINARA_REQUIRE_ADMIN_SECRET_ON_LOOPBACK;
  process.env.ADMIN_SECRET = "ltm-route-secret";
  process.env.MARINARA_REQUIRE_ADMIN_SECRET_ON_LOOPBACK = "true";
  let cleanup: (() => void | Promise<void>) | undefined;
  let releaseRuntimeOverride: (() => void) | undefined;
  let storageService: any;
  let modelCalls = 0;
  const modelRequests: any[] = [];
  const completionOptions: any[] = [];
  const completionMessages: any[] = [];
  const debugOverrides: any[] = [];
  const loggedErrors: unknown[] = [];
  let failGameRefine = false;
  let emptyModelResponse = false;
  let noModelConnection = false;
  let truncatedModelResponse = false;
  let failGrammarOnce = false;
  let grammarErrorMessage = "";
  let fitContextMode: "normal" | "reduced" | "trimmed" = "normal";
  let abortInFlight = false;
  let abortReachedChatComplete = false;
  let notifyAbortChatComplete: (() => void) | undefined;
  const refineWarnings: any[] = [];
  const largeLoreEntry = `${"A".repeat(13_000)} ${"B".repeat(13_000)}`;
  let shortNameRosterEnabled = false;
  let scenarioError: unknown;
  try {
    assert.deepEqual(installed.manifest.permissions, [
      "agent-runtime",
      "chat-read",
      "chat-write",
      "routes",
      "storage",
      "ui",
    ]);
    assert.equal(installed.manifest.permissions.includes("network"), false);
    await assert.rejects(
      registerCapabilityWebRoutes(
        app,
        {
          ...installed,
          manifest: {
            ...installed.manifest,
            permissions: installed.manifest.permissions.filter((permission) => permission !== "routes"),
          },
        } as any,
        [],
        { prefix: "/api/permission-fixture" },
      ),
      /must declare the routes permission/,
    );
    const chats: any[] = ["chat-a", "chat-b"].map((id) => ({
      id,
      name: id === "chat-a" ? "Observatory" : "Archive",
      mode: "roleplay",
      characterIds: ["character-mara"],
      groupId: id === "chat-a" ? "observatory-branches" : null,
      personaId: null,
      connectionId: "connection-a",
      metadata: {},
      lastMessageAt: null,
      updatedAt: "2026-07-17T00:00:00.000Z",
    }));
    chats.push(
      {
        ...chats[0],
        id: "chat-persona-a",
        name: "Persona A",
        groupId: null,
        personaId: "persona-a",
      },
      {
        ...chats[1],
        id: "chat-persona-b",
        name: "Persona B",
        personaId: "persona-b",
      },
      {
        ...chats[0],
        id: "chat-renamed-branch",
        name: "Initial Chat Name",
        groupId: "renamed-branch-family",
        metadata: { branchName: "Final Branch" },
      },
      // Two sessions of one game share a group and neither is a branch. The branch belongs to the session it was made from.
      { ...chats[0], id: "session-1", name: "Quest — Session 1", mode: "game", groupId: "quest", metadata: {} },
      { ...chats[0], id: "session-2", name: "Quest — Session 2", mode: "game", groupId: "quest", metadata: {} },
      {
        ...chats[0],
        id: "session-1-branch",
        name: "New Branch",
        mode: "game",
        groupId: "quest",
        metadata: { branchName: "New Branch", branchParentChatId: "session-1" },
      },
      // Its session is gone, and the other sessions of its game are not where it came from.
      {
        ...chats[0],
        id: "deleted-session-branch",
        name: "Lost Branch",
        mode: "game",
        groupId: "quest-2",
        metadata: { branchName: "Lost Branch", branchParentChatId: "deleted-session" },
      },
      {
        ...chats[0],
        id: "quest-2-session",
        name: "Quest 2 — Session 2",
        mode: "game",
        groupId: "quest-2",
        metadata: {},
      },
      // The Engine hands packages a branch's title as its name, so unnamed branches all arrive as "New Branch".
      ...["chat-dragon-branch-1", "chat-dragon-branch-2"].map((id) => ({
        ...chats[0],
        id,
        name: "New Branch",
        groupId: "dragon-family",
        metadata: { branchName: "New Branch" },
      })),
      {
        ...chats[0],
        id: "chat-dragon-named-branch",
        name: "New Branch 2",
        groupId: "dragon-family",
        metadata: { branchName: "New Branch 2" },
      },
      // Listed after its branches, so the group's earlier name is a branch's.
      { ...chats[0], id: "chat-dragon", name: "Dragon Story", groupId: "dragon-family", metadata: {} },
      // Two more chats of that name: one on its own, and one whose group sorts before "dragon-family" but whose id sorts after.
      { ...chats[0], id: "a-dragon-solo", name: "Dragon Story", groupId: null, metadata: {} },
      { ...chats[0], id: "chat-dragon-twin", name: "Dragon Story", groupId: "a-dragon-family", metadata: {} },
      {
        ...chats[0],
        id: "chat-dragon-twin-branch",
        name: "Side Story",
        groupId: "a-dragon-family",
        metadata: { branchName: "Side Story" },
      },
      {
        ...chats[0],
        id: "chat-lone-branch",
        name: "New Branch",
        groupId: "lone-branch-family",
        metadata: { branchName: "New Branch" },
      },
      {
        ...chats[0],
        id: "chat-professor-mari",
        name: "Professor Mari",
        characterIds: ["__professor_mari__"],
        groupId: "professor-mari-only",
        metadata: {
          summaryEntries: [
            {
              id: "summary-mari",
              content: "Professor Mari must stay out of Long-Term Memory.",
              enabled: true,
            },
          ],
        },
      },
    );
    chats[0].metadata = {
      summaryEntries: [
        {
          id: "summary-a",
          content: "Mara seals the observatory gate at dusk.",
          enabled: true,
          rangeStartIndex: 1,
          rangeEndIndex: 12,
        },
      ],
    };
    chats[1].metadata = {
      summaryEntries: [
        {
          id: "summary-b",
          content: "The archive keeps a separate summary for the same character.",
          enabled: true,
          rangeStartIndex: 1,
          rangeEndIndex: 8,
        },
      ],
    };
    chats.push({
      id: "game-a",
      name: "Cobalt Campaign",
      mode: "game",
      characterIds: ["character-mara"],
      groupId: "observatory-branches",
      personaId: null,
      connectionId: "connection-a",
      metadata: {
        gameJournal: {
          entries: [
            {
              type: "location",
              title: "Moon Vault",
              content: "The party discovered the Moon Vault.",
              timestamp: "2026-07-17T01:00:00.000Z",
            },
          ],
          quests: [
            {
              id: "seal",
              name: "Break the Seal",
              description: "Open the observatory seal.",
              objectives: ["Find the cobalt key"],
              status: "active",
            },
          ],
          locations: ["Moon Vault"],
          npcLog: [],
          inventoryLog: [],
        },
        gamePreviousSessionSummaries: [
          {
            sessionNumber: 1,
            summary: "The party discovered the Moon Vault.",
            resumePoint: "Outside the cobalt seal.",
            partyDynamics: "Mara trusts the party more.",
            partyState: "The party holds the cobalt key.",
            keyDiscoveries: ["The Moon Vault lies beneath the observatory."],
            characterMoments: [],
            littleDetails: [],
            npcUpdates: [],
          },
        ],
        gameNpcs: [{ name: "Game NPC" }],
      },
      lastMessageAt: null,
      updatedAt: "2026-07-17T01:00:00.000Z",
    });
    chats.push({
      id: "game-empty",
      name: "Empty Campaign",
      mode: "game",
      characterIds: [],
      groupId: null,
      personaId: null,
      connectionId: "connection-a",
      metadata: {},
      lastMessageAt: null,
      updatedAt: "2026-07-17T01:00:00.000Z",
    });
    process.chdir(ltmStore);
    cleanup = await activate({
      api: {
        runtime: {
          isDebugAgentsEnabled() {
            return true;
          },
          logger: {
            debug() {},
            info() {},
            warn() {},
            error(error: unknown) {
              loggedErrors.push(error);
            },
            debugOverride(enabled: boolean, message: string, ...args: any[]) {
              debugOverrides.push({ enabled, message, args });
            },
          },
          languageModels: {
            async resolveForRequest(request: any) {
              modelRequests.push(request);
              if (noModelConnection) throw new Error("No language model connection is set up.");
              if (request.model === "missing-model")
                throw new Error("Language model connection not found: connection-a");
              // Any other resolver failure, such as the Engine's corrupt key file, can name an absolute path.
              if (request.model?.startsWith("corrupt-key-"))
                throw new Error(
                  `Encryption key file at /private/marinara/${request.model}/.encryption-key is corrupt.`,
                );
              return {
                name: "FixtureModel",
                connectionId: request.connectionId ?? "connection-a",
                model: request.model ?? "fixture-model",
                maxContext: 32_000,
                maxOutputTokens: 4_000,
                async chatComplete(_messages: any[], options: any) {
                  modelCalls += 1;
                  completionMessages.push(_messages);
                  completionOptions.push(options);
                  if (failGrammarOnce && options.responseFormat) {
                    failGrammarOnce = false;
                    throw new Error(`Custom OpenAIcompatible endpoint error 400: ${grammarErrorMessage}`);
                  }
                  if (abortInFlight) {
                    abortReachedChatComplete = true;
                    notifyAbortChatComplete?.();
                    return new Promise((_resolve, reject) => {
                      if (options.signal?.aborted) {
                        reject(new Error("aborted"));
                        return;
                      }
                      options.signal?.addEventListener(
                        "abort",
                        () => {
                          reject(new Error("aborted"));
                        },
                        { once: true },
                      );
                    });
                  }
                  return {
                    content: emptyModelResponse
                      ? ""
                      : truncatedModelResponse
                        ? '{"summary":"Recovered route extraction","units":[{"bucket":"timeline_event","subjectId":"observatory_gate_sealed","sectionKey":"event","text":"Mara sealed the observatory gate at dusk.","importance":"major","confidence":0.95,"salience":0.9,"status":"active","links":[{"target":"source_route_extract","relation":"extracted_from"}],"evidence":["source_note:source_route_extract"]},{"bucket":"timeline_event","subjectId":"unfinished'
                        : JSON.stringify({
                            summary: "Extracted observatory facts.",
                            units: [
                              {
                                bucket: "timeline_event",
                                subjectId: "observatory_gate_sealed",
                                sectionKey: "event",
                                text: "Mara sealed the observatory gate at dusk.",
                                importance: "major",
                                evidence: ["source_note:source_route_extract"],
                                confidence: 0.95,
                                salience: 0.9,
                                status: "active",
                                links: [],
                                sourceHash: "replaced-by-package",
                              },
                              {
                                bucket: "world_fact",
                                subjectId: "observatory_gate",
                                sectionKey: "facts",
                                text: "The observatory gate is sealed at dusk.",
                                importance: "major",
                                evidence: ["source_note:source_route_extract"],
                                confidence: 0.95,
                                salience: 0.9,
                                status: "active",
                                links: [
                                  {
                                    relation: "evidenced_by",
                                    target: "timeline_observatory_gate_sealed",
                                  },
                                ],
                                sourceHash: "replaced-by-package",
                              },
                              {
                                bucket: "character_fact",
                                subjectId: "mara",
                                subjectNames: ["Mara"],
                                sectionKey: "role",
                                text: "Mara seals the observatory gate at dusk.",
                                importance: "major",
                                evidence: ["source_note:source_route_extract"],
                                confidence: 0.95,
                                salience: 0.9,
                                status: "active",
                                links: [
                                  {
                                    relation: "evidenced_by",
                                    target: "timeline_observatory_gate_sealed",
                                  },
                                ],
                                sourceHash: "replaced-by-package",
                              },
                            ],
                          }),
                    finishReason: truncatedModelResponse ? "length" : "stop",
                    usage: {
                      promptTokens: 100,
                      completionTokens: 50,
                      totalTokens: 150,
                    },
                  };
                },
                fitContext(messages: any[], options: any) {
                  return {
                    messages,
                    maxTokens: fitContextMode === "reduced" ? 256 : options.maxTokens,
                    estimatedTokensBefore: 100,
                    estimatedTokensAfter: 100,
                    trimmed: fitContextMode === "trimmed",
                  };
                },
              };
            },
          },
          resources: {
            async listLorebooks() {
              return [];
            },
            async listCharacters() {
              return [
                {
                  id: "character-mara",
                  data: JSON.stringify({
                    name: "Mara",
                    description: "Mara keeps the observatory gate secure.",
                  }),
                  comment: "",
                },
                { id: "character-nyra", data: { name: "Nyra" }, comment: "" },
                { id: "character-rin-one", data: { name: "Rin" }, comment: "" },
                { id: "character-rin-two", data: { name: "Rin" }, comment: "" },
                {
                  id: "__professor_mari__",
                  data: { name: "Professor Mari" },
                  comment: "",
                },
                ...(shortNameRosterEnabled
                  ? [{ id: "char_alex_rivera", data: { name: "Alex Rivera" }, comment: "" }]
                  : []),
              ];
            },
            async listPersonas() {
              return [
                {
                  id: "persona-a",
                  data: { name: "Kira Luna", comment: "Space explorer" },
                },
                {
                  id: "persona-b",
                  data: { name: "Kira Luna", comment: "Private detective" },
                },
                ...(shortNameRosterEnabled ? [{ id: "persona_sam_carter", data: { name: "Sam Carter" } }] : []),
              ];
            },
          },
          persistence: {
            async getChat(chatId: string) {
              if (chatId === "chat-unreadable") throw new Error("ENOENT: open '/private/marinara/chats.db'");
              return chats.find((chat) => chat.id === chatId) ?? null;
            },
            async listChats() {
              return chats;
            },
            async listMessages(chatId: string) {
              return chatId === "chat-a"
                ? [
                    {
                      id: "message-a1",
                      chatId,
                      role: "user",
                      characterId: null,
                      content: "Mara asks about the observatory gate.",
                      activeSwipeIndex: 0,
                      extra: {},
                      createdAt: "2026-10-27T00:00:00.000Z",
                    },
                  ]
                : [];
            },
          },
        },
        registerService: () => () => undefined,
        files: ltmPackageFiles(dataDir),
        registerRoutes: (routes: any, options: { prefix: string }) =>
          registerCapabilityWebRoutes(app, installed as any, routes, options),
      },
    });
    await app.ready();
    // Direct handles on the vault the package activated; other packages get only a filtered note list.
    const ltmRoot = join(ltmStore, "long-term-memory");
    storageService = {
      root: ltmRoot,
      storage: new LongTermMemoryStorage(ltmRoot),
      drafts: new LongTermMemoryDraftStore(ltmRoot),
    };
    assert.deepEqual(registeredRoutes.sort(), EXPECTED_ROUTES);
    const headers = { "x-admin-secret": "ltm-route-secret" };
    const routeNoteFixture = {
      id: "world_route_fixture",
      title: "Route fixture",
      type: "world",
      status: "active",
      modes: ["roleplay"],
      scope: { chatId: "chat-a", chatIds: ["chat-a"] },
      tags: ["route_fixture"],
      keywords: ["cobalt"],
      links: [],
      sections: {
        facts: {
          text: "The cobalt key is beneath the observatory.",
          updatedAt: "2026-07-17T00:00:00.000Z",
        },
        history: {
          text: "The observatory was sealed after the eclipse.",
          updatedAt: "2026-07-17T00:00:00.000Z",
        },
      },
    };
    if (routeScenario !== "all") {
      const seededRouteNote = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes",
        headers,
        payload: routeNoteFixture,
      });
      assert.equal(seededRouteNote.statusCode, 201, seededRouteNote.body);
      if (routeScenario === "imports") {
        await storageService.storage.createNote({
          id: "source_route_extract",
          title: "Observatory report",
          type: "source",
          status: "active",
          modes: ["roleplay"],
          scope: { chatId: "chat-a", chatIds: ["chat-a"] },
          tags: ["source_summary"],
          keywords: [],
          links: [],
          provenance: { kind: "chat_summary", sourceId: "chat-a", entryId: "route-extract" },
          sections: {
            source: {
              text: "Mara seals the observatory gate at dusk.",
              updatedAt: "2026-07-17T00:00:00.000Z",
            },
          },
        });
      }
      if (routeScenario === "backup") {
        // Story dates must survive a backup round-trip: a chat piece's date and scan, and a date typed on a memory.
        const storyText = "Mara reaches the observatory. Three weeks later the gate opens.";
        const storyHash = createHash("sha256").update(storyText).digest("hex");
        await storageService.storage.createNote({
          id: "source_route_story",
          title: "Imported chat messages",
          type: "source",
          status: "active",
          modes: ["roleplay"],
          scope: { chatId: "chat-a", chatIds: ["chat-a"] },
          tags: ["imported_chat_messages"],
          keywords: [],
          links: [],
          provenance: { kind: "chat_transcript", sourceId: "chat-a", entryId: "route-story" },
          sections: {
            source: {
              text: storyText,
              updatedAt: "2026-07-17T00:00:00.000Z",
              evidence: ["chat:chat-a", "message_range:1-4"],
            },
          },
        });
        // createNote drops these fields, as it drops extractionFingerprint; updateNote stamps them.
        await storageService.storage.updateNote("source_route_story", {
          storyTime: { start: { date: "Spring 3", time: "dawn" }, origin: "world_state" },
          storyTimeScan: {
            sourceHash: storyHash,
            jumps: [{ quote: "Three weeks later", amount: 3, unit: "week" }],
          },
        });
        await storageService.storage.updateNote("world_route_fixture", {
          storyTime: { start: { date: "First of Frostmonth" }, origin: "manual" },
        });
        // Those writes skip the routes, so rebuild the recall index they mark stale.
        const storyRebuild = await app.inject({ method: "POST", url: "/api/long-term-memory/rebuild", headers });
        assert.equal(storyRebuild.statusCode, 200, storyRebuild.body);
        // The note editor types a date on a piece, clears it, and removes one time jump by its index and quote.
        const editText = "Mara waits. Two days later the bell rings. A week on, snow.";
        await storageService.storage.createNote({
          id: "source_route_story_edit",
          title: "Imported chat messages",
          type: "source",
          status: "active",
          modes: ["roleplay"],
          scope: { chatId: "chat-a", chatIds: ["chat-a"] },
          tags: ["imported_chat_messages"],
          keywords: [],
          links: [],
          provenance: { kind: "chat_transcript", sourceId: "chat-a", entryId: "route-story-edit" },
          sections: {
            source: {
              text: editText,
              updatedAt: "2026-07-17T00:00:00.000Z",
              evidence: ["chat:chat-a", "message_range:5-6"],
            },
          },
        });
        await storageService.storage.updateNote("source_route_story_edit", {
          storyTimeScan: {
            sourceHash: textHashForLtmSourceMaterial({ sourceText: editText }),
            jumps: [
              { quote: "Two days later", amount: 2, unit: "day" },
              { quote: "A week on", amount: 1, unit: "week" },
            ],
          },
        });
        const patchStory = (payload: object) =>
          app.inject({
            method: "PATCH",
            url: "/api/long-term-memory/notes/source_route_story_edit",
            headers,
            payload,
          });
        const automatedDate = await patchStory({ storyTime: { start: { date: "Day 2" }, origin: "world_state" } });
        assert.equal(automatedDate.statusCode, 400, "only a typed date can be set by hand");
        const typedDate = await patchStory({ storyTime: { start: { date: "Midwinter" }, origin: "manual" } });
        assert.equal(typedDate.statusCode, 200, typedDate.body);
        assert.deepEqual(typedDate.json().note.storyTime, { start: { date: "Midwinter" }, origin: "manual" });
        const storyDate = (id: string) =>
          app.inject({ method: "GET", url: `/api/long-term-memory/notes/${id}/story-date`, headers });
        const shownDate = await storyDate("source_route_story_edit");
        assert.equal(shownDate.statusCode, 200, shownDate.body);
        assert.deepEqual(shownDate.json(), {
          text: "Midwinter",
          source: "manual",
          typed: { start: { date: "Midwinter" }, origin: "manual" },
        });
        assert.equal((await storyDate("source_route_story_missing")).statusCode, 404);
        const clearedDate = await patchStory({ storyTime: null });
        assert.equal(clearedDate.statusCode, 200, clearedDate.body);
        assert.equal((await storageService.storage.getNote("source_route_story_edit"))?.storyTime, undefined);
        const staleJump = await patchStory({ removeStoryTimeJump: { index: 0, quote: "A week on" } });
        assert.equal(staleJump.statusCode, 409, staleJump.body);
        assert.equal(staleJump.json().code, "ltm_story_time_jump_changed");
        const removedJump = await patchStory({ removeStoryTimeJump: { index: 0, quote: "Two days later" } });
        assert.equal(removedJump.statusCode, 200, removedJump.body);
        assert.deepEqual(
          (await storageService.storage.getNote("source_route_story_edit"))?.storyTimeScan?.jumps.map(
            (entry: any) => entry.quote,
          ),
          ["A week on"],
        );
        // Find story dates: the scope counts each chat's pieces, and an empty apply is refused.
        const storyScope = await app.inject({ method: "GET", url: "/api/long-term-memory/story-dates/scope", headers });
        assert.equal(storyScope.statusCode, 200, storyScope.body);
        assert.deepEqual(
          storyScope.json().chats.find((entry: any) => entry.chatId === "chat-a"),
          { chatId: "chat-a", dated: 1, checked: 1, notChecked: 0 },
        );
        const badApply = await app.inject({
          method: "POST",
          url: "/api/long-term-memory/story-dates/apply",
          headers,
          payload: { rows: [] },
        });
        assert.equal(badApply.statusCode, 400, badApply.body);
        // Tidy's count takes the Vault list's scope as JSON in the query; anything else in it is refused.
        const tidyScopeUrl = (scope: string) => `/api/long-term-memory/tidy/scope?${new URLSearchParams({ scope })}`;
        const tidyChatScope = await app.inject({
          method: "GET",
          url: tidyScopeUrl(JSON.stringify({ chatId: "chat-a", chatIds: ["chat-a"] })),
          headers,
        });
        assert.equal(tidyChatScope.statusCode, 200, tidyChatScope.body);
        assert.equal(typeof tidyChatScope.json().count, "number");
        for (const bad of [
          "not json",
          JSON.stringify({ chatIds: "chat-a" }),
          JSON.stringify({ chat: "chat-a" }),
          "{}",
        ]) {
          const refused = await app.inject({ method: "GET", url: tidyScopeUrl(bad), headers });
          assert.equal(refused.statusCode, 400, refused.body);
        }
        // Preview needs a model connection; without one it says so and calls nothing.
        const callsBeforePreview = modelCalls;
        noModelConnection = true;
        const noConnection = await app.inject({
          method: "POST",
          url: "/api/long-term-memory/story-dates/preview",
          headers,
          payload: {},
        });
        noModelConnection = false;
        assert.equal(noConnection.statusCode, 400, noConnection.body);
        assert.equal(noConnection.json().code, "ltm_model_configuration");
        const storyPreview = await app.inject({
          method: "POST",
          url: "/api/long-term-memory/story-dates/preview",
          headers,
          payload: {},
        });
        // Every piece here is already dated or checked, so the preview has nothing to send.
        assert.equal(storyPreview.statusCode, 200, storyPreview.body);
        assert.deepEqual(
          [
            storyPreview.json().total,
            storyPreview.json().checked,
            storyPreview.json().pieces,
            storyPreview.json().next,
          ],
          [2, 0, [], null],
        );
        assert.equal(modelCalls, callsBeforePreview);
        // The story timeline answers for every memory in one request: the date text, the chat and the message order of
        // the piece the position came from.
        await storageService.storage.createNote({
          id: "source_route_story_b",
          title: "Imported chat messages",
          type: "source",
          status: "active",
          modes: ["roleplay"],
          scope: { chatId: "chat-b", chatIds: ["chat-b"] },
          tags: ["imported_chat_messages"],
          keywords: [],
          links: [],
          provenance: { kind: "chat_transcript", sourceId: "chat-b", entryId: "route-story-b" },
          sections: {
            source: {
              text: "Orin counts the stars.",
              updatedAt: "2026-07-17T00:00:00.000Z",
              evidence: ["chat:chat-b", "message_range:1-2"],
            },
          },
        });
        await storageService.storage.updateNote("source_route_story_b", {
          storyTime: { start: { date: "Day Zero" }, origin: "world_state" },
        });
        // createNote rewrites contributions as manual ones, so projectNote stamps the source contribution.
        for (const [id, chatId, sourceNoteId, text] of [
          ["world_route_timeline_a", "chat-a", "source_route_story_edit", "Orin keeps the observatory ledger."],
          ["world_route_timeline_b", "chat-b", "source_route_story_b", "Brant guards the archive door at night."],
          ["world_route_timeline_undated", "chat-a", undefined, "The harbor bell rings at noon."],
        ] as const) {
          await storageService.storage.createNote({
            id,
            title: id,
            type: "world",
            status: "active",
            modes: ["roleplay"],
            scope: { chatId, chatIds: [chatId] },
            tags: [],
            keywords: [],
            links: [],
            sections: { facts: { text, updatedAt: "2026-07-17T00:00:00.000Z" } },
          });
          if (sourceNoteId)
            await storageService.storage.projectNote(id, "world", (current: any) => ({
              ...current,
              sections: {
                facts: {
                  ...current.sections.facts,
                  contributions: [
                    {
                      owner: "source",
                      sourceNoteId,
                      sourceHash: "a".repeat(64),
                      text,
                      updatedAt: "2026-07-17T00:00:00.000Z",
                    },
                  ],
                },
              },
            }));
        }
        // Those writes skip the routes, so rebuild the recall index they mark stale.
        assert.equal(
          (await app.inject({ method: "POST", url: "/api/long-term-memory/rebuild", headers })).statusCode,
          200,
        );
        const timelineUrl = "/api/long-term-memory/notes/story-timeline";
        const timeline = await app.inject({ method: "GET", url: timelineUrl, headers });
        assert.equal(timeline.statusCode, 200, timeline.body);
        assert.deepEqual(
          timeline
            .json()
            .map((entry: any) => entry.id)
            .sort(),
          (await storageService.storage.listNotes()).map((note) => note.id).sort(),
          "one entry per memory",
        );
        const timelineById = new Map<string, any>(timeline.json().map((entry: any) => [entry.id, entry]));
        // Order follows message order within a chat: the piece at messages 1-4 sorts before the one at 5-6.
        assert.deepEqual(timelineById.get("source_route_story"), {
          id: "source_route_story",
          text: "Spring 3, dawn",
          source: "world_state",
          chatId: "chat-a",
          order: [4, 1],
        });
        assert.deepEqual(timelineById.get("source_route_story_edit"), {
          id: "source_route_story_edit",
          text: "Spring 3",
          end: "7 days after Spring 3",
          source: "counted",
          chatId: "chat-a",
          order: [6, 1],
        });
        // A memory is placed by the newest piece it came from, and a second chat carries its own chat id.
        assert.deepEqual(timelineById.get("world_route_timeline_a"), {
          id: "world_route_timeline_a",
          text: "7 days after Spring 3",
          source: "counted",
          asOf: true,
          chatId: "chat-a",
          order: [6, 1],
        });
        assert.deepEqual(timelineById.get("world_route_timeline_b"), {
          id: "world_route_timeline_b",
          text: "Day Zero",
          source: "world_state",
          asOf: true,
          chatId: "chat-b",
          order: [2, 1],
        });
        // A date typed on a memory has a text but no chat piece, so no order; an undated memory has neither.
        assert.deepEqual(timelineById.get("world_route_fixture"), {
          id: "world_route_fixture",
          text: "First of Frostmonth",
          source: "manual",
          typed: { start: { date: "First of Frostmonth" }, origin: "manual" },
        });
        assert.deepEqual(timelineById.get("world_route_timeline_undated"), {
          id: "world_route_timeline_undated",
          source: "unknown",
        });
        // A damaged source file can be a piece of any chat, so only stored dates are shown until it is gone.
        const damagedPiece = join(storageService.root, "vault", "sources", "source_route_story_damaged.json");
        const { invalidateLtmVaultSnapshot } =
          await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/persistence/vault-snapshot.ts");
        await writeFile(damagedPiece, "{");
        invalidateLtmVaultSnapshot(storageService.root);
        try {
          const beside = await app.inject({ method: "GET", url: timelineUrl, headers });
          assert.equal(beside.statusCode, 200, beside.body);
          const besideById = new Map<string, any>(beside.json().map((entry: any) => [entry.id, entry]));
          for (const id of ["source_route_story", "world_route_timeline_b", "world_route_fixture"])
            assert.deepEqual(besideById.get(id), timelineById.get(id), id);
          assert.deepEqual(besideById.get("source_route_story_edit"), {
            id: "source_route_story_edit",
            source: "unknown",
            chatId: "chat-a",
          });
          assert.deepEqual(besideById.get("world_route_timeline_a"), {
            id: "world_route_timeline_a",
            source: "unknown",
            asOf: true,
            chatId: "chat-a",
          });
          assert.deepEqual((await storyDate("source_route_story_edit")).json(), { source: "unknown" });
          assert.equal((await storyDate("source_route_story")).json().text, "Spring 3, dawn");
        } finally {
          await rm(damagedPiece);
        }
        assert.equal((await storyDate("source_route_story_edit")).json().text, "Spring 3");
        // The notes list's filters pick the same memories, and a page is not a timeline filter.
        const chatBNotes = await app.inject({
          method: "GET",
          url: "/api/long-term-memory/notes?scopeChatIds=chat-b",
          headers,
        });
        const chatBTimeline = await app.inject({ method: "GET", url: `${timelineUrl}?scopeChatIds=chat-b`, headers });
        assert.equal(chatBTimeline.statusCode, 200, chatBTimeline.body);
        const chatBIds = chatBNotes.json().map((note: any) => note.id);
        assert.ok(
          chatBIds.includes("world_route_timeline_b") && chatBIds.length < timelineById.size,
          "a filtered list",
        );
        assert.deepEqual(
          chatBTimeline
            .json()
            .map((entry: any) => entry.id)
            .sort(),
          [...chatBIds].sort(),
        );
        assert.equal((await app.inject({ method: "GET", url: `${timelineUrl}?limit=5`, headers })).statusCode, 400);
        const backupDraft = await storageService.drafts.createDraft({
          source: { sourceNoteId: "source_route_review", chatId: "chat-a" },
          scope: { chatId: "chat-a", chatIds: ["chat-a"] },
          modes: ["roleplay"],
          response: { summary: "Route backup fixture", mutations: [] },
        });
        await addRejectedSuggestions(
          {
            ...backupDraft,
            extractionOutcome: {
              state: "partial_success",
              totalCandidates: 1,
              keptUnits: 0,
              droppedUnits: 1,
              droppedCandidates: [
                {
                  index: 0,
                  reason: "invalid_format",
                  message: "Backup fixture rejection.",
                  snippet: "A backup fixture rejection.",
                },
              ],
              droppedCandidateDetailsTruncated: false,
            },
          } as any,
          storageService.root,
        );
      }
    }
    if (routeScenario === "all") {
      assert.equal(
        (
          await app.inject({
            method: "GET",
            url: "/api/long-term-memory/settings",
          })
        ).statusCode,
        403,
      );
      assert.equal(
        (
          await app.inject({
            method: "GET",
            url: "/api/long-term-memory/settings",
            headers,
          })
        ).statusCode,
        200,
      );
      // Sharing is per Agent: each Agent's Can read and Can add are saved on their own.
      {
        const putAccess = (longTermMemoryPackageAccess: unknown) =>
          app.inject({
            method: "PUT",
            url: "/api/long-term-memory/settings",
            headers,
            payload: { longTermMemoryPackageAccess },
          });
        const accessOf = async () =>
          (await app.inject({ method: "GET", url: "/api/long-term-memory/settings", headers })).json()
            .longTermMemoryPackageAccess;
        const recallService = createLtmRecallService(storageService.storage);
        assert.deepEqual(
          JSON.parse(await readFile(join(storageService.root, "config", "settings.json"), "utf8"))
            .longTermMemoryPackageAccess,
          { slurp2: { read: true, add: false }, noodle: { read: true, add: false } },
          "activation must save the per-Agent map from the default switches, which records that the migration ran",
        );
        const recallAs = (caller: string) =>
          recallService.recall({ caller, queryText: "cobalt archive", characterIds: ["char-share"] });
        const granted = await putAccess({ slurp2: { read: true, add: true }, noodle: { read: false } });
        assert.equal(granted.statusCode, 200, granted.body);
        assert.deepEqual(await accessOf(), {
          slurp2: { read: true, add: true },
          noodle: { read: false, add: false },
        });
        assert.ok(await recallAs("slurp2"), "an Agent with Can read on must read");
        assert.equal(await recallAs("noodle"), null, "an Agent with Can read off must not read");
        assert.equal(await recallAs("tally"), null, "an Agent the user never added must not read");
        assert.equal(packageAccess({ longTermMemoryPackageAccess: await accessOf() }, "slurp2").add, true);
        const addOff = await putAccess({ slurp2: { add: false } });
        assert.equal(addOff.statusCode, 200, addOff.body);
        assert.deepEqual(
          (await accessOf()).slurp2,
          { read: true, add: false },
          "changing one switch must keep the Agent's other switch",
        );
        assert.equal(packageAccess({ longTermMemoryPackageAccess: await accessOf() }, "slurp2").add, false);
        assert.equal((await putAccess({ noodle: { add: true } })).statusCode, 200);
        assert.equal(
          (await accessOf()).noodle.add,
          false,
          "an Agent that does not offer adding memories must never get Can add",
        );
        assert.equal(
          (await putAccess({ "Bad Name!": { read: true } })).statusCode,
          400,
          "a malformed Agent id must be rejected",
        );
        assert.equal((await putAccess({ noodle: null })).statusCode, 200);
        assert.equal((await accessOf()).noodle, undefined, "null must remove the Agent");
        assert.equal(await recallAs("noodle"), null, "a removed Agent must not read");
        assert.deepEqual(
          (await putAccess({ slurp2: { read: false, add: false }, noodle: { read: true } })).json()
            .longTermMemoryPackageAccess,
          { slurp2: { read: false, add: false }, noodle: { read: true, add: false } },
        );
      }
      const status = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/status",
        headers,
      });
      assert.equal(status.statusCode, 200, status.body);
      assert.deepEqual(Object.keys(status.json().notes).sort(), [
        "byStatus",
        "byType",
        "pendingDrafts",
        "savedMemories",
        "sourceNotes",
        "total",
      ]);
      assert.deepEqual(
        {
          total: status.json().notes.total,
          sourceNotes: status.json().notes.sourceNotes,
          savedMemories: status.json().notes.savedMemories,
          pendingDrafts: status.json().notes.pendingDrafts,
        },
        { total: 0, sourceNotes: 0, savedMemories: 0, pendingDrafts: 0 },
      );
      const chatMemoriesFor = async (chatId: string) =>
        app.inject({ method: "GET", url: `/api/long-term-memory/chat-memories/${chatId}`, headers });
      assert.deepEqual((await chatMemoriesFor("chat-a")).json(), {
        chatMemories: null,
        readFrom: "messages",
        readFromOverride: null,
        reading: false,
        hidden: null,
        destinationScope: null,
      });
      chats[1].metadata = { longTermMemoryChatMemories: "review", longTermMemoryChatReadFrom: "summaries" };
      assert.deepEqual((await chatMemoriesFor("chat-b")).json(), {
        chatMemories: "review",
        readFrom: "summaries",
        readFromOverride: "summaries",
        reading: false,
        hidden: null,
        destinationScope: null,
      });
      // The global "Read from" is what a chat with no choice reads; a stored choice still wins.
      const savedReadFrom = await app.inject({
        method: "PUT",
        url: "/api/long-term-memory/extraction-settings",
        headers,
        payload: { autoImportReadFrom: "summaries" },
      });
      assert.equal(savedReadFrom.statusCode, 200);
      assert.equal(savedReadFrom.json().autoImportReadFrom, "summaries", "the global Read from round-trips");
      assert.equal(
        (await app.inject({ method: "GET", url: "/api/long-term-memory/extraction-settings", headers })).json()
          .autoImportReadFrom,
        "summaries",
      );
      assert.deepEqual((await chatMemoriesFor("chat-a")).json(), {
        chatMemories: null,
        readFrom: "summaries",
        readFromOverride: null,
        reading: false,
        hidden: null,
        destinationScope: null,
      });
      const chatAMetadata = chats[0].metadata;
      chats[0].metadata = { longTermMemoryChatReadFrom: "bogus" };
      assert.deepEqual(
        (await chatMemoriesFor("chat-a")).json(),
        {
          chatMemories: null,
          readFrom: "summaries",
          readFromOverride: null,
          reading: false,
          hidden: null,
          destinationScope: null,
        },
        "an invalid stored Read from follows the global default",
      );
      chats[0].metadata = chatAMetadata;
      chats[1].metadata = { longTermMemoryChatReadFrom: "messages" };
      const ownChoice = (await chatMemoriesFor("chat-b")).json();
      assert.equal(ownChoice.readFrom, "messages", "a chat's own choice beats the global one");
      assert.equal(ownChoice.readFromOverride, "messages");
      assert.equal(
        (
          await app.inject({
            method: "PUT",
            url: "/api/long-term-memory/extraction-settings",
            headers,
            payload: { autoImportReadFrom: "everything" },
          })
        ).statusCode,
        400,
        "an unknown Read from is refused",
      );
      await app.inject({
        method: "PUT",
        url: "/api/long-term-memory/extraction-settings",
        headers,
        payload: { autoImportReadFrom: "messages" },
      });
      chats[1].metadata = JSON.stringify({ longTermMemoryChatMemories: "everything" });
      assert.deepEqual(
        (await chatMemoriesFor("chat-b")).json(),
        {
          chatMemories: null,
          readFrom: "messages",
          readFromOverride: null,
          reading: false,
          hidden: null,
          destinationScope: null,
        },
        "an unknown stored choice reads as the global default",
      );
      // "Save new memories to": a stored write scope is returned as is; a global, empty or invalid one reads as none.
      const storedDestination = { characterIds: ["character-a"], chatIds: ["chat-b"], chatId: "chat-b" };
      chats[1].metadata = { longTermMemoryChatDestination: storedDestination };
      assert.deepEqual((await chatMemoriesFor("chat-b")).json().destinationScope, storedDestination);
      for (const invalid of [{}, null, "chat-b", { chatIds: "chat-b" }]) {
        chats[1].metadata = { longTermMemoryChatDestination: invalid };
        assert.equal((await chatMemoriesFor("chat-b")).json().destinationScope, null, JSON.stringify(invalid));
      }
      chats[1].metadata = {};
      assert.equal((await chatMemoriesFor("missing-chat")).statusCode, 404);
      // Retry is for a chat that reads its messages on its own; the default here is manual.
      const retryFor = async (chatId: string) =>
        app.inject({ method: "POST", url: `/api/long-term-memory/chat-memories/${chatId}/retry`, headers });
      assert.equal((await retryFor("missing-chat")).statusCode, 404);
      assert.equal((await retryFor("chat-a")).statusCode, 409);
      const missingInjection = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/last-injection/no-recorded-recall",
        headers,
      });
      assert.deepEqual(missingInjection.json(), {
        memoryCount: 0,
        tokenCount: 0,
        memories: [],
        state: "not_recorded",
        dispatchedAt: null,
        attempt: null,
      });
      const zeroMatchReceipt = await recordLongTermMemoryZeroMatch("zero-match-chat", storageService.root);
      assert.ok(zeroMatchReceipt);
      assert.equal(Array.isArray(zeroMatchReceipt.chunks), true);
      assert.equal(zeroMatchReceipt.chunks.length, 0);
      const zeroMatchInjection = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/last-injection/zero-match-chat",
        headers,
      });
      assert.equal(zeroMatchInjection.statusCode, 200, zeroMatchInjection.body);
      assert.deepEqual(
        {
          memoryCount: zeroMatchInjection.json().memoryCount,
          tokenCount: zeroMatchInjection.json().tokenCount,
          memories: zeroMatchInjection.json().memories,
          state: zeroMatchInjection.json().state,
        },
        { memoryCount: 0, tokenCount: 0, memories: [], state: "no_matches" },
      );
      assert.ok(
        typeof zeroMatchInjection.json().dispatchedAt === "string" &&
          Number.isFinite(Date.parse(zeroMatchInjection.json().dispatchedAt)),
        "a zero-match recall must carry a parseable dispatchedAt timestamp",
      );
      const recallZeroMatch = await prepareGenerationLongTermMemory({
        root: storageService.root,
        chatId: "game-empty",
        chatMode: "game",
        characterIds: [],
        messages: [{ role: "user", content: "A query that matches no saved memory." }],
      });
      assert.equal(recallZeroMatch, null, "a zero-match recall injects nothing");
      const recalledZeroMatch = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/last-injection/game-empty",
        headers,
      });
      assert.equal(recalledZeroMatch.json().state, "no_matches");
      assert.equal(recalledZeroMatch.json().memoryCount, 0);
      assert.equal(recalledZeroMatch.json().attempt?.outcome, "completed");
      assert.equal(recalledZeroMatch.json().attempt?.reason, "no_matches");
      assert.equal(recalledZeroMatch.json().attempt?.confirmed, false);
      assert.equal(
        zeroMatchInjection.json().attempt,
        null,
        "a direct zero-match receipt without a recall attempt must stay unrecorded",
      );
      const missingDraft = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/drafts/10000000-0000-4000-8000-000000000099/accept",
        headers,
        payload: {},
      });
      assert.equal(missingDraft.statusCode, 404, missingDraft.body);
      assert.equal(missingDraft.json().code, "ltm_draft_not_found");
      assert.deepEqual(Object.keys(status.json().indexes).sort(), [
        "averageMemoryTokens",
        "chunkCount",
        "chunkFormatVersion",
        "dirty",
        "embeddedChunkCount",
        "embeddingSource",
        "embeddingsAvailable",
        "errors",
        "generatedAt",
        "health",
        "indexedEmbeddingSource",
        "noteCount",
        "rebuildState",
        "sourceHash",
        "warnings",
      ]);
      assert.equal("generationId" in status.json().indexes, false);
      assert.equal("manifestAvailable" in status.json().indexes, false);
      const created = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes",
        headers,
        payload: {
          id: "world_route_fixture",
          title: "Route fixture",
          type: "world",
          status: "active",
          modes: ["roleplay"],
          scope: { chatId: "chat-a", chatIds: ["chat-a"] },
          tags: ["route_fixture"],
          keywords: ["cobalt"],
          links: [],
          sections: {
            facts: {
              text: "The cobalt key is beneath the observatory.",
              updatedAt: "2026-07-17T00:00:00.000Z",
            },
            history: {
              text: "The observatory was sealed after the eclipse.",
              updatedAt: "2026-07-17T00:00:00.000Z",
            },
          },
        },
      });
      assert.equal(created.statusCode, 201, created.body);
      const secondCreated = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes",
        headers,
        payload: {
          ...created.json().note,
          id: "world_route_second",
          title: "Second route fixture",
          scope: { chatId: "chat-z", chatIds: ["chat-z"] },
          links: [{ target: "world_route_fixture", relation: "involves" }],
        },
      });
      assert.equal(secondCreated.statusCode, 201, secondCreated.body);
      const unfiltered = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/notes",
        headers,
      });
      assert.equal(unfiltered.statusCode, 200, unfiltered.body);
      assert.equal(
        unfiltered.json().some((note: any) => note.id === "world_route_fixture"),
        true,
      );
      const byIds = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/notes?ids=world_route_second,world_route_fixture,world_route_second,world_missing_route",
        headers,
      });
      assert.equal(byIds.statusCode, 200, byIds.body);
      assert.deepEqual(
        byIds.json().map((note: any) => note.id),
        ["world_route_second", "world_route_fixture"],
      );
      assert.equal(byIds.headers["x-ltm-has-more"], undefined);
      assert.equal(byIds.headers["x-ltm-next-offset"], undefined);
      // The memories that link to one, from any place: the editor asks for these instead of loading every memory.
      const linksTo = async (id: string) => {
        const response = await app.inject({ method: "GET", url: `/api/long-term-memory/notes?linksTo=${id}`, headers });
        assert.equal(response.statusCode, 200, response.body);
        return response.json().map((note: any) => note.id);
      };
      assert.deepEqual(await linksTo("world_route_fixture"), ["world_route_second"]);
      assert.deepEqual(await linksTo("world_route_second"), []);
      for (const [key, value] of [
        ["type", "world"],
        ["status", "active"],
        ["tag", "route_fixture"],
        ["linksTo", "world_route_second"],
        ["scopeChatIds", "chat-a"],
        ["scopeGroupId", "group-a"],
        ["scopeGroupIds", "group-a"],
        ["scopeCharacterIds", "character-a"],
        ["scopePersonaId", "persona-a"],
        ["scopePersonaIds", "persona-a"],
        ["includeGlobal", "false"],
        ["offset", "0"],
        ["limit", "1"],
      ]) {
        const incompatible = await app.inject({
          method: "GET",
          url: `/api/long-term-memory/notes?ids=world_route_fixture&${key}=${value}`,
          headers,
        });
        assert.equal(incompatible.statusCode, 400, `${key}: ${incompatible.body}`);
      }
      const emptyIds = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/notes?ids=",
        headers,
      });
      assert.equal(emptyIds.statusCode, 400, emptyIds.body);
      const malformedIds = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/notes?ids=INVALID-ID",
        headers,
      });
      assert.equal(malformedIds.statusCode, 400, malformedIds.body);
      const overflowIds = await app.inject({
        method: "GET",
        url: `/api/long-term-memory/notes?ids=${Array.from({ length: 101 }, (_, index) => `world_route_overflow_${index}`).join(",")}`,
        headers,
      });
      assert.equal(overflowIds.statusCode, 400, overflowIds.body);
      const conflictingScope = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes",
        headers,
        payload: {
          ...created.json().note,
          id: "world_route_scope_conflict",
          scope: { chatId: "chat-a", chatIds: ["chat-b"] },
        },
      });
      assert.equal(conflictingScope.statusCode, 400, conflictingScope.body);
      const recentEvents = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/events?noteId=world_route_fixture&limit=5",
        headers,
      });
      assert.equal(recentEvents.statusCode, 200, recentEvents.body);
      assert.equal(recentEvents.json().events[0]?.target, "world_route_fixture");
      const globalScopeRejected = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes",
        headers,
        payload: { ...created.json().note, id: "world_route_global_rejected", title: "Global rejected", scope: {} },
      });
      assert.equal(globalScopeRejected.statusCode, 400, globalScopeRejected.body);
      assert.match(globalScopeRejected.json().error, /place where this memory is available/u);
      const missingTitle = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes",
        headers,
        payload: { ...created.json().note, id: "world_missing_route_title", title: undefined },
      });
      assert.equal(missingTitle.statusCode, 400, missingTitle.body);
      const missingCharacterSubject = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes",
        headers,
        payload: { ...created.json().note, id: "char_missing_route_subject", type: "character" },
      });
      assert.equal(missingCharacterSubject.statusCode, 400, missingCharacterSubject.body);
      const validCharacter = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes",
        headers,
        payload: {
          ...created.json().note,
          id: "char_route_subject",
          type: "character",
          scope: { chatId: "chat-validation", chatIds: ["chat-validation"] },
          subjects: [{ key: "character:character-mara", ref: { kind: "character", id: "character-mara" } }],
        },
      });
      assert.equal(validCharacter.statusCode, 201, validCharacter.body);
      // Tidy sections: an unusable model reply, a stale revision and a missing memory are refused without a write.
      const beforeSectionTidy = await storageService.storage.getNote("char_route_subject");
      const sectionTidyPreview = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/tidy-sections/preview",
        headers,
        payload: { noteId: "char_route_subject" },
      });
      assert.equal(sectionTidyPreview.statusCode, 400, sectionTidyPreview.body);
      assert.equal(sectionTidyPreview.json().code, "ltm_model_output_unusable");
      const staleSectionTidy = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/tidy-sections/apply",
        headers,
        payload: { noteId: "char_route_subject", revision: "0".repeat(64), sections: { facts: "Mara is careful." } },
      });
      assert.equal(staleSectionTidy.statusCode, 409, staleSectionTidy.body);
      assert.equal(staleSectionTidy.json().code, "ltm_section_tidy_changed");
      // A rewrite as long as the preview allows reaches apply: 20,000 Hangul characters are 60 KB of UTF-8.
      const longSectionTidy = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/tidy-sections/apply",
        headers,
        payload: { noteId: "char_route_subject", revision: "0".repeat(64), sections: { facts: "마".repeat(20_000) } },
      });
      assert.equal(longSectionTidy.statusCode, 409, longSectionTidy.body);
      const badSectionTidy = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/tidy-sections/apply",
        headers,
        payload: { noteId: "char_route_subject", revision: "stale", sections: {} },
      });
      assert.equal(badSectionTidy.statusCode, 400, badSectionTidy.body);
      const missingSectionTidy = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/tidy-sections/preview",
        headers,
        payload: { noteId: "char_route_missing" },
      });
      assert.equal(missingSectionTidy.statusCode, 404, missingSectionTidy.body);
      assert.deepEqual(await storageService.storage.getNote("char_route_subject"), beforeSectionTidy);
      const invalidCharacterPatch = await app.inject({
        method: "PATCH",
        url: "/api/long-term-memory/notes/char_route_subject",
        headers,
        payload: { subjects: [] },
      });
      assert.equal(invalidCharacterPatch.statusCode, 400, invalidCharacterPatch.body);
      // An update made from an old copy is refused as that before anything else is checked, so the editor reloads.
      const patchFromVersion = (payload: object) =>
        app.inject({
          method: "PATCH",
          url: "/api/long-term-memory/notes/char_route_subject",
          headers,
          payload,
        });
      const subjectVersion = beforeSectionTidy!.version;
      for (const payload of [{ title: "From an old copy" }, { scope: {} }]) {
        const fromOldCopy = await patchFromVersion({ ...payload, expectedVersion: subjectVersion + 1 });
        assert.equal(fromOldCopy.statusCode, 409, fromOldCopy.body);
        assert.equal(fromOldCopy.json().code, "ltm_note_version_conflict");
      }
      // A backup restore can bring back another copy with the same version, which only its time tells apart.
      const fromReplacedCopy = await patchFromVersion({
        title: "From a copy that was replaced",
        expectedVersion: subjectVersion,
        expectedUpdatedAt: "2020-01-01T00:00:00.000Z",
      });
      assert.equal(fromReplacedCopy.statusCode, 409, fromReplacedCopy.body);
      assert.equal(fromReplacedCopy.json().code, "ltm_note_version_conflict");
      assert.deepEqual(await storageService.storage.getNote("char_route_subject"), beforeSectionTidy);
      const versionOnly = await patchFromVersion({
        expectedVersion: subjectVersion,
        expectedUpdatedAt: beforeSectionTidy!.updatedAt,
      });
      assert.equal(versionOnly.statusCode, 400, "a version alone changes nothing");
      const fromCurrentCopy = await patchFromVersion({
        title: beforeSectionTidy!.title,
        expectedVersion: subjectVersion,
        expectedUpdatedAt: beforeSectionTidy!.updatedAt,
      });
      assert.equal(fromCurrentCopy.statusCode, 200, fromCurrentCopy.body);
      assert.equal(fromCurrentCopy.json().note.expectedVersion, undefined);
      await storageService.storage.createNote({
        ...created.json().note,
        id: "char_legacy_route_correction",
        title: "Legacy character",
        type: "character",
        scope: { chatId: "chat-validation", chatIds: ["chat-validation"] },
      });
      const legacySubjectCorrection = await app.inject({
        method: "PATCH",
        url: "/api/long-term-memory/notes/char_legacy_route_correction",
        headers,
        payload: { subjects: [{ key: "character:character-mara", ref: { kind: "character", id: "character-mara" } }] },
      });
      assert.equal(legacySubjectCorrection.statusCode, 200, legacySubjectCorrection.body);
      await storageService.storage.createNote({
        ...created.json().note,
        id: "world_legacy_route_correction",
        title: undefined,
        scope: { chatId: "chat-validation", chatIds: ["chat-validation"] },
      });
      const legacyCorrection = await app.inject({
        method: "PATCH",
        url: "/api/long-term-memory/notes/world_legacy_route_correction",
        headers,
        payload: { title: "Corrected legacy title" },
      });
      assert.equal(legacyCorrection.statusCode, 200, legacyCorrection.body);
      const renamePreview = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/world_route_fixture/sections/rename-preview",
        headers,
        payload: { fromSectionKey: "facts", toSectionKey: "details" },
      });
      assert.equal(renamePreview.statusCode, 200, renamePreview.body);
      assert.deepEqual(renamePreview.json(), {
        fromSectionKey: "facts",
        toSectionKey: "details",
        rewrittenDraftCount: 0,
        rewrittenDraftIds: [],
      });
      const renamed = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/world_route_fixture/sections/rename",
        headers,
        payload: { fromSectionKey: "facts", toSectionKey: "details" },
      });
      assert.equal(renamed.statusCode, 200, renamed.body);
      assert.deepEqual(Object.keys(renamed.json().note.sections), ["details", "history"]);
      assert.equal(renamed.json().note.sections.details.text, "The cobalt key is beneath the observatory.");
      assert.equal(renamed.json().rebuild.status, "complete");
      const rebuildPath = join(ltmStore, "long-term-memory", "indexes", "recall.json");
      await rm(rebuildPath, { force: true });
      await mkdir(rebuildPath);
      const savedWithStaleRecall = await app.inject({
        method: "PATCH",
        url: "/api/long-term-memory/notes/world_route_fixture",
        headers,
        payload: { title: "Route fixture saved while recall is stale" },
      });
      assert.equal(savedWithStaleRecall.statusCode, 200, savedWithStaleRecall.body);
      assert.equal(savedWithStaleRecall.json().rebuild.status, "deferred");
      assert.equal(
        (await storageService.storage.getNote("world_route_fixture"))?.title,
        "Route fixture saved while recall is stale",
        "ordinary edits persist even when their required recall rebuild fails",
      );
      await rm(rebuildPath, { recursive: true, force: true });
      const rebuiltAfterFailure = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/rebuild",
        headers,
      });
      assert.equal(rebuiltAfterFailure.statusCode, 200, rebuiltAfterFailure.body);
      // #1193: a stop-word/filter save must persist first and then await a recall-index
      // rebuild, returning its outcome; recall-only and equivalent spelling saves must not.
      const indexBeforeSettings = JSON.parse(await readFile(rebuildPath, "utf8"));
      const indexedSettingsSave = await app.inject({
        method: "PUT",
        url: "/api/long-term-memory/settings",
        headers,
        payload: { longTermMemoryStopWords: ["cobalt"] },
      });
      assert.equal(indexedSettingsSave.statusCode, 200, indexedSettingsSave.body);
      assert.equal(indexedSettingsSave.json().rebuild?.status, "complete");
      assert.deepEqual(indexedSettingsSave.json().longTermMemoryStopWords, ["cobalt"]);
      const indexAfterSettings = JSON.parse(await readFile(rebuildPath, "utf8"));
      assert.notEqual(
        indexAfterSettings.sourceHash,
        indexBeforeSettings.sourceHash,
        "a stop-word change must have rebuilt the recall index before responding",
      );
      const equivalentSettingsSave = await app.inject({
        method: "PUT",
        url: "/api/long-term-memory/settings",
        headers,
        payload: { longTermMemoryStopWords: ["Cobalt"] },
      });
      assert.equal(equivalentSettingsSave.statusCode, 200, equivalentSettingsSave.body);
      assert.equal(equivalentSettingsSave.json().rebuild, null);
      const recallOnlySettingsSave = await app.inject({
        method: "PUT",
        url: "/api/long-term-memory/settings",
        headers,
        payload: { longTermMemoryBudgetTokens: 2048 },
      });
      assert.equal(recallOnlySettingsSave.statusCode, 200, recallOnlySettingsSave.body);
      assert.equal(recallOnlySettingsSave.json().rebuild, null);
      assert.equal(
        JSON.parse(await readFile(rebuildPath, "utf8")).sourceHash,
        indexAfterSettings.sourceHash,
        "recall-only settings must not rebuild the recall index",
      );
      // Try reads the unsaved settings from its own body and leaves the saved ones and the vault alone.
      const readSettings = async () =>
        (await app.inject({ method: "GET", url: "/api/long-term-memory/settings", headers })).json();
      const savedSettings = await readSettings();
      const trySettings = {
        longTermMemoryBudgetTokens: 512,
        longTermMemoryScoreThreshold: 0,
        longTermMemoryRecallContextMessages: savedSettings.longTermMemoryRecallContextMessages,
        longTermMemoryRecallStyle: savedSettings.longTermMemoryRecallStyle,
        longTermMemorySemanticWeight: savedSettings.longTermMemorySemanticWeight,
        longTermMemoryLexicalWeight: savedSettings.longTermMemoryLexicalWeight,
        longTermMemoryGraphWeight: savedSettings.longTermMemoryGraphWeight,
        longTermMemoryKeywordWeight: savedSettings.longTermMemoryKeywordWeight,
        longTermMemoryIncludeResolved: savedSettings.longTermMemoryIncludeResolved,
        longTermMemoryRecallPreamble: savedSettings.longTermMemoryRecallPreamble,
      };
      const postTry = (payload: Record<string, unknown>) =>
        app.inject({ method: "POST", url: "/api/long-term-memory/settings/try", headers, payload });
      const tried = await postTry({ chatId: "chat-a", messageId: "message-a1", settings: trySettings });
      assert.equal(tried.statusCode, 200, tried.body);
      assert.equal(tried.json().chat.id, "chat-a");
      assert.equal(tried.json().message.id, "message-a1");
      const typed = await postTry({ chatId: "chat-a", text: "Where is the cobalt key?", settings: trySettings });
      assert.equal(typed.statusCode, 200, typed.body);
      assert.equal(typed.json().message.id, null);
      const missingChat = await postTry({ chatId: "chat-nowhere", settings: trySettings });
      assert.equal(missingChat.statusCode, 404, missingChat.body);
      assert.deepEqual(missingChat.json(), { error: "Chat not found" });
      for (const [payload, reason] of [
        [{ settings: { ...trySettings, longTermMemoryEnabled: false } }, "an unknown setting"],
        [{ settings: trySettings, save: true }, "an unknown field"],
        [{ settings: {} }, "missing settings"],
        [{ settings: { ...trySettings, longTermMemoryBudgetTokens: 1 } }, "a setting out of range"],
        [{ settings: trySettings, text: "a".repeat(20_001) }, "a message over the limit"],
        [{ settings: trySettings, chatId: "chat-a", messageId: "message-a1", text: "typed" }, "a message and a text"],
      ] as const) {
        const refused = await postTry(payload);
        assert.equal(refused.statusCode, 400, `${reason}: ${refused.body}`);
      }
      const tooLarge = await postTry({ settings: trySettings, text: "a".repeat(130 * 1024) });
      assert.equal(tooLarge.statusCode, 413, tooLarge.body);
      assert.deepEqual(await readSettings(), savedSettings, "trying settings saves nothing");
      assert.equal(JSON.parse(await readFile(rebuildPath, "utf8")).sourceHash, indexAfterSettings.sourceHash);
      const filterOffSettingsSave = await app.inject({
        method: "PUT",
        url: "/api/long-term-memory/settings",
        headers,
        payload: { longTermMemoryStopWordsFilterGenerated: false, longTermMemoryStopWords: ["observatory"] },
      });
      assert.equal(filterOffSettingsSave.statusCode, 200, filterOffSettingsSave.body);
      assert.equal(filterOffSettingsSave.json().rebuild?.status, "complete");
      const filterOffStopWordsSave = await app.inject({
        method: "PUT",
        url: "/api/long-term-memory/settings",
        headers,
        payload: { longTermMemoryStopWords: ["settings", "route"] },
      });
      assert.equal(filterOffStopWordsSave.statusCode, 200, filterOffStopWordsSave.body);
      assert.equal(
        filterOffStopWordsSave.json().rebuild,
        null,
        "stop words are irrelevant to chunking while filter-generated is off",
      );
      const filterOnSettingsSave = await app.inject({
        method: "PUT",
        url: "/api/long-term-memory/settings",
        headers,
        payload: { longTermMemoryStopWordsFilterGenerated: true, longTermMemoryStopWords: ["observatory"] },
      });
      assert.equal(filterOnSettingsSave.statusCode, 200, filterOnSettingsSave.body);
      assert.equal(filterOnSettingsSave.json().rebuild?.status, "complete");
      const builtRecallIndex = await readFile(rebuildPath, "utf8");
      await rm(rebuildPath, { force: true });
      await mkdir(rebuildPath);
      const settingsSaveWithFailedRebuild = await app.inject({
        method: "PUT",
        url: "/api/long-term-memory/settings",
        headers,
        payload: { longTermMemoryStopWords: ["cobalt"] },
      });
      assert.equal(settingsSaveWithFailedRebuild.statusCode, 200, settingsSaveWithFailedRebuild.body);
      assert.equal(settingsSaveWithFailedRebuild.json().rebuild?.status, "deferred");
      assert.deepEqual(
        (
          await app.inject({
            method: "GET",
            url: "/api/long-term-memory/settings",
            headers,
          })
        ).json().longTermMemoryStopWords,
        ["cobalt"],
        "a failed rebuild must not roll settings back or re-report them as unsaved",
      );
      await rm(rebuildPath, { recursive: true, force: true });
      const failedSettingsStatus = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/status",
        headers,
      });
      assert.equal(failedSettingsStatus.json().indexes.rebuildState, "failed");
      assert.deepEqual(failedSettingsStatus.json().indexes.errors, [{ index: "recall", code: "index_rebuild_failed" }]);
      // The raw failure names the vault's file paths.
      const fixedRebuildFailure = "The latest index rebuild failed; see the server log.";
      assert.deepEqual(failedSettingsStatus.json().indexes.warnings, [fixedRebuildFailure]);
      // The integrity check reports a failed rebuild only beside a readable index.
      await writeFile(rebuildPath, builtRecallIndex);
      const failedSettingsIntegrity = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/integrity",
        headers,
      });
      assert.equal(
        failedSettingsIntegrity.json().issues.find((issue: any) => issue.code === "index_rebuild_failed")?.message,
        fixedRebuildFailure,
      );
      assert.equal(failedSettingsIntegrity.json().ok, false);
      const checkedFailedStatus = await app.inject({ method: "GET", url: "/api/long-term-memory/status", headers });
      assert.equal(checkedFailedStatus.json().indexes.dirty, true, "the check leaves a failed rebuild dirty");
      assert.equal(checkedFailedStatus.json().indexes.rebuildState, "failed");
      // Restore defaults through the settings route so a later rebuild succeeds without
      // resetting extraction settings mid-scenario (reset rewrites legacy prompt state).
      const restoredSettings = await app.inject({
        method: "PUT",
        url: "/api/long-term-memory/settings",
        headers,
        payload: {
          longTermMemoryStopWords: [],
          longTermMemoryStopWordsFilterGenerated: true,
          longTermMemoryBudgetTokens: 4096,
        },
      });
      assert.equal(restoredSettings.statusCode, 200, restoredSettings.body);
      assert.equal(restoredSettings.json().rebuild?.status, "complete");
      assert.equal((await readFile(rebuildPath, "utf8")).length > 0, true);
      {
        // soup/vault-fix-bar (#2700): a write that leaves the indexed text alone, as resolving or restoring a rejected
        // suggestion does, marks the index dirty without rebuilding it. The check clears that, and only that.
        const { markLtmIndexesBuilding, markLtmIndexesClean, markLtmIndexesDirty } =
          await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/persistence/index-state.ts");
        const ltmRoot = join(ltmStore, "long-term-memory");
        const get = async (path: string) =>
          (await app.inject({ method: "GET", url: `/api/long-term-memory/${path}`, headers })).json();
        await markLtmIndexesDirty(ltmRoot);
        assert.equal((await get("status")).indexes.dirty, true);
        const verified = await get("integrity");
        assert.equal(verified.ok, true, JSON.stringify(verified.issues));
        assert.equal((await get("status")).indexes.dirty, false, "a verified index is no longer dirty");
        const currentIndex = await readFile(rebuildPath, "utf8");
        await writeFile(rebuildPath, JSON.stringify({ ...JSON.parse(currentIndex), sourceHash: "0".repeat(64) }));
        await markLtmIndexesDirty(ltmRoot);
        const outdated = await get("integrity");
        assert.deepEqual(
          outdated.issues.map((issue: any) => issue.code),
          ["index_source_hash_mismatch", "indexes_dirty"],
        );
        assert.equal((await get("status")).indexes.dirty, true, "an outdated index stays dirty");
        await writeFile(rebuildPath, currentIndex);
        assert.equal((await get("integrity")).ok, true);
        await markLtmIndexesBuilding(ltmRoot);
        assert.equal((await get("integrity")).ok, false, "a running rebuild is not reported healthy");
        assert.equal((await get("status")).indexes.rebuildState, "building");
        await markLtmIndexesClean(ltmRoot);
      }
      {
        // A host that cannot show hidden messages must not cost a stop-word save its index rebuild (#1914).
        const { configurePackageRuntime, getPackageRuntime } =
          await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/package-runtime.ts");
        const { readLtmHiddenMessages, writeLtmHiddenMessages } =
          await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/persistence/hidden-messages.ts");
        const ltmRoot = join(ltmStore, "long-term-memory");
        const originalHost = getPackageRuntime();
        const owned = { "chat-a": { "note-a": ["message-a1"] } };
        let savedWithJammedHost: Awaited<ReturnType<typeof app.inject>> | undefined;
        try {
          await writeLtmHiddenMessages(owned, ltmRoot);
          configurePackageRuntime({
            ...originalHost,
            persistence: {
              ...originalHost.persistence,
              async setMessagesHiddenFromAI() {
                throw new Error("host cannot show messages");
              },
            },
          });
          savedWithJammedHost = await app.inject({
            method: "PUT",
            url: "/api/long-term-memory/settings",
            headers,
            payload: { longTermMemoryStopWords: ["quartz"] },
          });
        } finally {
          configurePackageRuntime(originalHost);
        }
        assert.equal(savedWithJammedHost.statusCode, 200, savedWithJammedHost.body);
        assert.equal(savedWithJammedHost.json().rebuild?.status, "complete", "the index still rebuilds");
        assert.deepEqual(await readLtmHiddenMessages(ltmRoot), owned, "and the record stays for a later retry");
        await writeLtmHiddenMessages({}, ltmRoot);
        const clearedStopWords = await app.inject({
          method: "PUT",
          url: "/api/long-term-memory/settings",
          headers,
          payload: { longTermMemoryStopWords: [] },
        });
        assert.equal(clearedStopWords.json().rebuild?.status, "complete", clearedStopWords.body);
      }
      const renameSectionCollision = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/world_route_fixture/sections/rename",
        headers,
        payload: { fromSectionKey: "details", toSectionKey: "history" },
      });
      assert.equal(renameSectionCollision.statusCode, 409, renameSectionCollision.body);
      assert.equal(renameSectionCollision.json().code, "ltm_section_already_exists");
      const rebuiltStatus = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/status",
        headers,
      });
      assert.equal(rebuiltStatus.json().indexes.chunkFormatVersion, 8);
      assert.ok(
        Number.isInteger(rebuiltStatus.json().indexes.averageMemoryTokens) &&
          rebuiltStatus.json().indexes.averageMemoryTokens >= 1,
        "indexed memories report their average recall cost",
      );
      {
        // Stored vectors only count while they belong to the source recall embeds with now (#1304).
        const { configurePackageRuntime, getPackageRuntime } =
          await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/package-runtime.ts");
        const originalHost = getPackageRuntime();
        const fixtureSource = (spaceId: string, label: string) => ({
          spaceId,
          label,
          async embed(texts: string[]) {
            return texts.map(() => [1, 0]);
          },
        });
        const useSource = (source: ReturnType<typeof fixtureSource>) =>
          configurePackageRuntime({ ...originalHost, embeddings: source, resolveEmbeddings: async () => source });
        const embeddingStatus = async () =>
          (await app.inject({ method: "GET", url: "/api/long-term-memory/status", headers })).json().indexes;
        let restored: Awaited<ReturnType<typeof app.inject>> | undefined;
        try {
          useSource(fixtureSource("source-fixture-a", "Source fixture A"));
          const built = await app.inject({ method: "POST", url: "/api/long-term-memory/rebuild", headers });
          assert.equal(built.statusCode, 200, built.body);
          const matching = await embeddingStatus();
          assert.equal(matching.embeddingsAvailable, true);
          assert.equal(matching.embeddingSource, "Source fixture A");
          assert.equal(matching.indexedEmbeddingSource, "Source fixture A");
          useSource(fixtureSource("source-fixture-b", "Source fixture B"));
          const switched = await embeddingStatus();
          assert.equal(switched.embeddingsAvailable, false, "a switched source must not read as available");
          assert.equal(switched.embeddingSource, "Source fixture B");
          assert.equal(switched.indexedEmbeddingSource, "Source fixture A");
          assert.equal(switched.embeddedChunkCount > 0, true);
        } finally {
          configurePackageRuntime(originalHost);
          // Asserted after the block so a restore failure cannot replace the case's own assertion error.
          restored = await app.inject({ method: "POST", url: "/api/long-term-memory/rebuild", headers });
        }
        assert.equal(restored.statusCode, 200, restored.body);
      }
      const batch = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/batch",
        headers,
        payload: {
          noteIds: ["world_route_fixture", "world_route_missing"],
          modes: ["roleplay", "game"],
          addTags: ["batch_fixture"],
        },
      });
      assert.equal(batch.statusCode, 200, batch.body);
      assert.equal(batch.json().status, "partial");
      assert.deepEqual(batch.json().updatedNoteIds, ["world_route_fixture"]);
      assert.deepEqual(batch.json().failedNoteIds, ["world_route_missing"]);
      assert.deepEqual((await storageService.storage.getNote("world_route_fixture")).modes, ["roleplay", "game"]);
      assert.equal((await storageService.storage.getNote("world_route_fixture")).tags.includes("batch_fixture"), true);
      const tooManyBatchIds = Array.from({ length: 101 }, (_, index) => `world_batch_${index}`);
      const invalidBatch = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/batch",
        headers,
        payload: { noteIds: tooManyBatchIds, status: "archived" },
      });
      assert.equal(invalidBatch.statusCode, 400, invalidBatch.body);
      const notSource = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/world_route_fixture/extract",
        headers,
        payload: {},
      });
      assert.equal(notSource.statusCode, 400, notSource.body);
      const concurrent = await Promise.all(
        [1, 2].map(() =>
          app.inject({
            method: "POST",
            url: "/api/long-term-memory/notes",
            headers,
            payload: {
              id: "world_concurrent_fixture",
              title: "Concurrent fixture",
              type: "world",
              status: "active",
              modes: ["roleplay"],
              scope: { chatId: "chat-concurrent", chatIds: ["chat-concurrent"] },
              tags: [],
              keywords: [],
              links: [],
              sections: {
                facts: {
                  text: "Only one create may commit.",
                  updatedAt: "2026-07-17T00:00:00.000Z",
                },
              },
            },
          }),
        ),
      );
      assert.deepEqual(concurrent.map((response) => response.statusCode).sort(), [201, 409]);
      const globalCreate = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes",
        headers,
        payload: {
          id: "world_global_create_fixture",
          type: "world",
          status: "active",
          modes: ["roleplay"],
          scope: {},
          tags: [],
          keywords: [],
          links: [],
          sections: {
            facts: {
              text: "New memories require an explicit place.",
              updatedAt: "2026-07-17T00:00:00.000Z",
            },
          },
        },
      });
      assert.equal(globalCreate.statusCode, 400, globalCreate.body);
      const listed = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/notes?scopeChatIds=chat-a&includeGlobal=false",
        headers,
      });
      assert.equal(
        listed.json().some((note: any) => note.id === "world_route_fixture"),
        true,
      );
      const personaScoped = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes",
        headers,
        payload: {
          id: "world_persona_scoped",
          title: "Persona-scoped fixture",
          type: "world",
          status: "active",
          modes: ["roleplay"],
          scope: {
            chatId: "chat-a",
            chatIds: ["chat-a"],
            personaId: "persona-fixture",
            personaIds: ["persona-fixture"],
          },
          tags: ["route_fixture"],
          keywords: [],
          links: [],
          sections: {
            facts: {
              text: "Only the matching persona may see this fixture.",
              updatedAt: "2026-07-17T00:00:00.000Z",
            },
          },
        },
      });
      assert.equal(personaScoped.statusCode, 201, personaScoped.body);
      const globalizePersonaScoped = await app.inject({
        method: "PATCH",
        url: "/api/long-term-memory/notes/world_persona_scoped",
        headers,
        payload: { scope: {} },
      });
      assert.equal(globalizePersonaScoped.statusCode, 400, globalizePersonaScoped.body);
      assert.match(globalizePersonaScoped.json().error, /scope-removal action/);
      assert.deepEqual((await storageService.storage.getNote("world_persona_scoped"))?.scope, {
        chatId: "chat-a",
        chatIds: ["chat-a"],
        personaId: "persona-fixture",
        personaIds: ["persona-fixture"],
      });
      const missingPersonaScope = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/notes?scopeChatIds=chat-a&includeGlobal=false",
        headers,
      });
      assert.equal(
        missingPersonaScope.json().some((note: any) => note.id === "world_persona_scoped"),
        true,
      );
      const matchingPersonaScope = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/notes?scopeChatIds=chat-a&scopePersonaId=persona-fixture&includeGlobal=false",
        headers,
      });
      assert.equal(
        matchingPersonaScope.json().some((note: any) => note.id === "world_persona_scoped"),
        true,
      );
      const removePersonaChatScope = await app.inject({
        method: "DELETE",
        url: "/api/long-term-memory/notes/world_persona_scoped/scope/current-chat",
        headers,
        payload: { chatId: "chat-a" },
      });
      assert.equal(removePersonaChatScope.statusCode, 200, removePersonaChatScope.body);
      assert.equal(removePersonaChatScope.json().deleted, false);
      assert.deepEqual((await storageService.storage.getNote("world_persona_scoped"))?.scope, {
        personaId: "persona-fixture",
        personaIds: ["persona-fixture"],
      });
      const chatOnly = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes",
        headers,
        payload: {
          id: "world_chat_only_scope",
          title: "Chat-only fixture",
          type: "world",
          status: "active",
          modes: ["roleplay"],
          scope: { chatId: "chat-a", chatIds: ["chat-a"] },
          tags: [],
          keywords: [],
          links: [],
          sections: {
            facts: {
              text: "This fixture has no remaining explicit scope.",
              updatedAt: "2026-07-17T00:00:00.000Z",
            },
          },
        },
      });
      assert.equal(chatOnly.statusCode, 201, chatOnly.body);
      const removeFinalChatScope = await app.inject({
        method: "DELETE",
        url: "/api/long-term-memory/notes/world_chat_only_scope/scope/current-chat",
        headers,
        payload: { chatId: "chat-a" },
      });
      assert.equal(removeFinalChatScope.statusCode, 200, removeFinalChatScope.body);
      assert.equal(removeFinalChatScope.json().deleted, true);
      assert.equal(removeFinalChatScope.json().activityLogCleaned, true);
      assert.equal(await storageService.storage.getNote("world_chat_only_scope"), null);
      await storageService.storage.createNote({
        id: "world_concurrent_scope_removal",
        title: "Concurrent scope removal fixture",
        type: "world",
        status: "active",
        modes: ["roleplay"],
        scope: {
          chatId: "chat-a",
          chatIds: ["chat-a", "chat-b"],
          personaId: "persona-fixture",
        },
        tags: [],
        keywords: [],
        links: [],
        sections: {
          facts: {
            text: "Concurrent removals must not restore a removed scope.",
            updatedAt: "2026-07-17T00:00:00.000Z",
          },
        },
      });
      await Promise.all([
        storageService.storage.removeNoteFromScope("world_concurrent_scope_removal", { chatIds: ["chat-a"] }),
        storageService.storage.removeNoteFromScope("world_concurrent_scope_removal", { chatIds: ["chat-b"] }),
      ]);
      assert.deepEqual((await storageService.storage.getNote("world_concurrent_scope_removal"))?.scope, {
        personaId: "persona-fixture",
        personaIds: ["persona-fixture"],
      });
    }
    if (routeScenario === "all" || routeScenario === "scope-identity") {
      if (routeScenario === "scope-identity") {
        shortNameRosterEnabled = true;
        const shortNameChat = {
          ...chats[0],
          id: "chat-short-name-identity",
          name: "Short Name Identity",
          characterIds: ["char_alex_rivera"],
          groupId: null,
          personaId: "persona_sam_carter",
          metadata: {},
        };
        chats.push(shortNameChat);
        const identityScope = { chatId: shortNameChat.id, chatIds: [shortNameChat.id] };
        const alexKey = "character:char_alex_rivera";
        const samKey = "persona:persona_sam_carter";
        const localFamilySource = {
          id: "source_short_name_identity",
          title: "Alex meets Sam",
          type: "source",
          status: "active",
          modes: ["roleplay"],
          scope: identityScope,
          tags: ["source_summary"],
          keywords: [],
          links: [],
          provenance: { kind: "chat_summary", sourceId: shortNameChat.id, entryId: "short-name-identity" },
          sections: {
            source: {
              text: "Alex meets Sam at the docks. Alex waits at the docks. Alex trusts Sam. Alex skips this detail. Alex has an invalid review. Alex and Sam remain distinct. Alex from a missing source. Alex from a stale source. Alex from a scope-stale source.",
              updatedAt: "2026-07-17T00:00:00.000Z",
            },
          },
        };
        await storageService.storage.createNote(localFamilySource);
        await storageService.storage.createNote({
          id: "char_short_name_alex_memory",
          title: "Alex Rivera",
          type: "character",
          status: "active",
          modes: ["roleplay"],
          scope: identityScope,
          tags: [],
          keywords: [],
          links: [],
          subjects: [{ key: alexKey, ref: { kind: "character", id: "char_alex_rivera" } }],
          sections: { facts: { text: "Alex Rivera studies maps.", updatedAt: "2026-07-17T00:00:00.000Z" } },
        });
        await storageService.storage.createNote({
          id: "char_short_name_sam_memory",
          title: "Sam Carter",
          type: "character",
          status: "active",
          modes: ["roleplay"],
          scope: identityScope,
          tags: [],
          keywords: [],
          links: [],
          subjects: [{ key: samKey, ref: { kind: "persona", id: "persona_sam_carter" } }],
          sections: { facts: { text: "Sam Carter keeps the route.", updatedAt: "2026-07-17T00:00:00.000Z" } },
        });
        const shortNameSource = await storageService.storage.getNote(localFamilySource.id);
        const identityNotes = [
          await storageService.storage.getNote("char_short_name_alex_memory"),
          await storageService.storage.getNote("char_short_name_sam_memory"),
        ].filter(Boolean);
        const roster = [
          { kind: "character" as const, id: "char_alex_rivera", name: "Alex Rivera" },
          { kind: "persona" as const, id: "persona_sam_carter", name: "Sam Carter" },
        ];
        let candidateNumber = 0;
        const makeIdentityUnit = (bucket: "character_fact" | "relationship_state", names: string[], text: string) => ({
          id: `10000000-0000-4000-8000-${String(++candidateNumber).padStart(12, "0")}`,
          bucket,
          claimKind: "static" as const,
          subjectId: names.join("_").toLowerCase(),
          sectionKey: bucket === "relationship_state" ? "relationship" : "facts",
          text,
          importance: "major" as const,
          keywords: [],
          evidence: [`source_note:${localFamilySource.id}`],
          confidence: 0.95,
          salience: 0.8,
          status: "active" as const,
          links: [],
          sourceHash: sourceHashForLtmSourceNote(shortNameSource),
          subjectNames: names,
        });
        const deriveDropped = (unit: any, sourceNote: any = shortNameSource, scope: any = identityScope) => {
          const catalog = buildTrustedLtmSubjectCatalog({
            roster,
            notes: identityNotes as any,
            localSourceNotes: [sourceNote],
          });
          const resolved = prepareLtmSubjectIdentityContext({
            units: [unit],
            catalog,
            scope,
            mode: "roleplay",
            sourceBackedNpcSourceText: sourceNote.sections.source.text,
            sourceBackedNpcSourceTitle: sourceNote.title,
          }).resolve({ units: [unit], existingNotes: identityNotes as any });
          assert.equal(resolved.units.length, 0, `short-name candidate ${unit.text} must require review`);
          assert.equal(resolved.droppedCandidates.length, 1, `short-name candidate ${unit.text} must be recoverable`);
          assert.equal(resolved.droppedCandidates[0]!.reason, "ambiguous_subject");
          assert.equal(resolved.diagnostics[0]?.severity, "warning");
          assert.ok(resolved.droppedCandidates[0]!.identityReview);
          assert.ok(resolved.droppedCandidates[0]!.recoveryCandidate);
          return resolved.droppedCandidates[0]!;
        };
        const addIdentitySuggestion = async (sourceNote: any, scope: any, candidate: any) => {
          const sourceHash = sourceHashForLtmSourceNote(sourceNote);
          const extractionFingerprint = extractionFingerprintForLtmSourceNote(sourceNote, {
            extractionMode: "roleplay",
          });
          const fixtureDraft = ltmExtractionDraftSchema.parse({
            id: candidate.recoveryCandidate.id,
            createdAt: "2026-07-17T00:00:00.000Z",
            updatedAt: "2026-07-17T00:00:00.000Z",
            source: { sourceNoteId: sourceNote.id, chatId: scope.chatId, sourceHash, extractionFingerprint },
            scope,
            modes: ["roleplay"],
            summary: "Short-name identity review fixture",
            mutations: [],
          });
          await addRejectedSuggestions(
            {
              ...fixtureDraft,
              extractionOutcome: {
                state: "partial_success",
                totalCandidates: 1,
                keptUnits: 0,
                droppedUnits: 1,
                droppedCandidates: [candidate],
                droppedCandidateDetailsTruncated: false,
              },
            } as any,
            storageService.root,
          );
          const saved = await readAllRejectedSuggestions(storageService.root);
          return saved.find((item: any) => item.candidate.recoveryCandidate?.id === candidate.recoveryCandidate?.id)!;
        };
        const shortNameCatalog = buildTrustedLtmSubjectCatalog({
          roster,
          notes: identityNotes as any,
          localSourceNotes: [shortNameSource],
        });
        assert.equal(
          shortNameCatalog.entries.some((entry: any) => entry.sourceScope === "local_source"),
          false,
          "short source names must not seed a local identity beside the trusted roster",
        );
        assert.equal(
          identityNotes.some((note: any) =>
            note.subjects?.some((subject: any) => subject.ref?.kind === "local_character"),
          ),
          false,
        );
        const alexUnit = makeIdentityUnit("character_fact", ["Alex"], "Alex waits at the docks.");
        const alexDropped = deriveDropped(alexUnit);
        assert.deepEqual(
          alexDropped.identityReview?.map((participant: any) => ({
            name: participant.name,
            keys: participant.candidates.map((candidate: any) => candidate.subject.key),
            allowDifferent: participant.allowDifferent,
          })),
          [{ name: "Alex", keys: [alexKey], allowDifferent: true }],
        );
        const siblingDraft = await storageService.drafts.createDraft({
          source: { sourceNoteId: shortNameSource.id, chatId: identityScope.chatId },
          scope: identityScope,
          modes: ["roleplay"],
          response: { summary: "An independent sibling review", mutations: [] },
        });
        const alexSuggestion = await addIdentitySuggestion(shortNameSource, identityScope, alexDropped);
        assert.equal(alexSuggestion.source.sourceHash, sourceHashForLtmSourceNote(shortNameSource));
        assert.deepEqual(
          alexSuggestion.source.extractionFingerprint,
          extractionFingerprintForLtmSourceNote(shortNameSource, { extractionMode: "roleplay" }),
        );
        const alexBefore = await storageService.storage.getNote("char_short_name_alex_memory");
        const alexBind = await app.inject({
          method: "POST",
          url: `/api/long-term-memory/rejected-suggestions/${alexSuggestion.id}/resolve-identity`,
          headers,
          payload: { choices: [{ name: "Alex", action: "bind", subjectKey: alexKey }] },
        });
        assert.equal(alexBind.statusCode, 200, alexBind.body);
        assert.equal(alexBind.json().resolved, true);
        assert.equal(alexBind.json().draft.reviewRequired, true);
        assert.equal(alexBind.json().draft.status, "pending");
        assert.equal(
          alexBind.json().draft.mutations.some((mutation: any) => mutation.noteId === "char_short_name_alex_memory"),
          true,
          "trusted bind must reuse the existing memory",
        );
        assert.equal(
          alexBind.json().draft.mutations.some((mutation: any) => mutation.kind === "create_note"),
          false,
          "trusted bind must not fork a new memory",
        );
        assert.equal(
          alexBind.json().draft.mutations.some((mutation: any) => mutation.kind === "set_title"),
          false,
          "trusted bind must not rename the existing memory",
        );
        assert.equal((await storageService.storage.getNote("char_short_name_alex_memory")).title, alexBefore.title);
        assert.deepEqual(
          (await storageService.storage.getNote("char_short_name_alex_memory")).sections,
          alexBefore.sections,
        );
        assert.equal((await storageService.drafts.getDraft(siblingDraft.id)).status, "pending");
        const draftCountAfterBind = (await storageService.drafts.listDrafts()).length;
        const alexRepeat = await app.inject({
          method: "POST",
          url: `/api/long-term-memory/rejected-suggestions/${alexSuggestion.id}/resolve-identity`,
          headers,
          payload: { choices: [{ name: "Alex", action: "bind", subjectKey: alexKey }] },
        });
        assert.equal(alexRepeat.statusCode, 200, alexRepeat.body);
        assert.equal(alexRepeat.json().draft.id, alexBind.json().draft.id);
        assert.equal((await storageService.drafts.listDrafts()).length, draftCountAfterBind);
        const changedAlexChoice = await app.inject({
          method: "POST",
          url: `/api/long-term-memory/rejected-suggestions/${alexSuggestion.id}/resolve-identity`,
          headers,
          payload: { choices: [{ name: "Alex", action: "different" }] },
        });
        assert.equal(changedAlexChoice.statusCode, 409, changedAlexChoice.body);
        await storageService.drafts.deleteDraft(siblingDraft.id);

        const relationshipUnit = makeIdentityUnit("relationship_state", ["Alex", "Sam"], "Alex trusts Sam.");
        const relationshipDropped = deriveDropped(relationshipUnit);
        assert.deepEqual(
          relationshipDropped.identityReview?.map((participant: any) => participant.name),
          ["Alex", "Sam"],
        );
        const relationshipSuggestion = await addIdentitySuggestion(shortNameSource, identityScope, relationshipDropped);
        const remainingReview = await app.inject({
          method: "GET",
          url: "/api/long-term-memory/rejected-suggestions",
          headers,
        });
        const rememberedAlex = remainingReview
          .json()
          .suggestions.find((item: any) => item.id === relationshipSuggestion.id);
        assert.equal(
          rememberedAlex.candidate.identityReview[0].matchedSubjectKey,
          alexKey,
          "a participant already chosen in another pending candidate must not be asked about again",
        );
        assert.equal(rememberedAlex.candidate.identityReview[1].matchedSubjectKey, undefined);
        const relationshipResponse = await app.inject({
          method: "POST",
          url: `/api/long-term-memory/rejected-suggestions/${relationshipSuggestion.id}/resolve-identity`,
          headers,
          payload: {
            choices: [
              { name: "Alex", action: "bind", subjectKey: alexKey },
              { name: "Sam", action: "different" },
            ],
          },
        });
        assert.equal(relationshipResponse.statusCode, 200, relationshipResponse.body);
        const relationshipDraft = relationshipResponse.json().draft;
        assert.equal(relationshipDraft.reviewRequired, true);
        const relationshipNote = relationshipDraft.mutations.find(
          (mutation: any) => mutation.note?.type === "relationship",
        )?.note;
        assert.ok(relationshipNote, "different-character recovery must retain a relationship mutation");
        const savedSamChoice = (await readAllRejectedSuggestions(storageService.root))
          .find((item: any) => item.id === relationshipSuggestion.id)
          ?.identityResolution.choices.find((choice: any) => choice.name === "Sam");
        assert.equal(savedSamChoice.action, "different");
        assert.equal(savedSamChoice.subject.ref.kind, "local_character");
        assert.notEqual(savedSamChoice.subject.key, samKey);
        assert.deepEqual(
          relationshipNote.subjects.map((subject: any) => subject.key).sort(),
          [alexKey, savedSamChoice.subject.key].sort(),
          "relationship recovery must use the chosen keys for both participants",
        );
        const reloadedCatalog = await loadTrustedLtmSubjectCatalog(identityScope, storageService.root);
        assert.equal(
          reloadedCatalog.identityChoices.some((choice: any) => choice.name === "Sam" && choice.action === "different"),
          true,
          "a fresh loader must read saved identity choices",
        );
        const reimportedRelationship = prepareLtmSubjectIdentityContext({
          units: [relationshipUnit],
          catalog: reloadedCatalog,
          scope: identityScope,
          mode: "roleplay",
        }).resolve({ units: [relationshipUnit], existingNotes: identityNotes as any });
        assert.equal(reimportedRelationship.droppedCandidates.length, 0);
        assert.deepEqual(
          reimportedRelationship.units[0]?.subjects?.map((subject: any) => subject.key).sort(),
          [alexKey, savedSamChoice.subject.key].sort(),
        );
        const samCharacter = makeIdentityUnit("character_fact", ["Sam"], "Sam knows astronomy.");
        const sameSam = prepareLtmSubjectIdentityContext({
          units: [samCharacter],
          catalog: reloadedCatalog,
          scope: identityScope,
          mode: "roleplay",
        }).resolve({ units: [samCharacter], existingNotes: identityNotes as any });
        assert.deepEqual(
          sameSam.units[0]?.subjectKeys,
          [savedSamChoice.subject.key],
          "a different-character decision applies to character memories as well as relationships",
        );
        const pendingUnit = makeIdentityUnit("character_fact", ["Alex"], "Alex hums while mapping stars.");
        const pendingSuggestion = await addIdentitySuggestion(
          shortNameSource,
          identityScope,
          deriveDropped(pendingUnit),
        );
        const pendingBind = await app.inject({
          method: "POST",
          url: `/api/long-term-memory/rejected-suggestions/${pendingSuggestion.id}/resolve-identity`,
          headers,
          payload: { choices: [{ name: "Alex", action: "bind", subjectKey: alexKey }] },
        });
        assert.equal(pendingBind.statusCode, 200, pendingBind.body);
        const pendingDraftId = pendingBind.json().draft.id;
        assert.equal((await storageService.drafts.getDraft(pendingDraftId)).status, "pending");
        for (const recoveredDraft of [alexBind.json().draft, relationshipDraft]) {
          const mutationIds = recoveredDraft.mutations.map((mutation: any) => mutation.id);
          const preflight = await app.inject({
            method: "POST",
            url: `/api/long-term-memory/drafts/${recoveredDraft.id}/preflight`,
            headers,
            payload: { mutationIds },
          });
          assert.equal(preflight.statusCode, 200, preflight.body);
          assert.deepEqual(preflight.json().blockedMutationIds, []);
          const accepted = await app.inject({
            method: "POST",
            url: `/api/long-term-memory/drafts/${recoveredDraft.id}/accept`,
            headers,
            payload: { mutationIds },
          });
          assert.equal(accepted.statusCode, 200, accepted.body);
          assert.deepEqual(
            new Set(accepted.json().appliedMutationIds),
            new Set(mutationIds),
            "recovered drafts must pass the normal review/apply path only after explicit acceptance",
          );
        }
        assert.equal((await storageService.storage.getNote("char_short_name_alex_memory")).title, "Alex Rivera");
        const skipUnit = makeIdentityUnit("character_fact", ["Alex"], "Alex skips this detail.");
        const skipSuggestion = await addIdentitySuggestion(shortNameSource, identityScope, deriveDropped(skipUnit));
        const skipResponse = await app.inject({
          method: "POST",
          url: `/api/long-term-memory/rejected-suggestions/${skipSuggestion.id}/resolve-identity`,
          headers,
          payload: { choices: [{ name: "Alex", action: "skip" }] },
        });
        assert.equal(skipResponse.statusCode, 200, skipResponse.body);
        assert.equal(skipResponse.json().draft, null);
        assert.equal(
          (
            await app.inject({
              method: "GET",
              url: `/api/long-term-memory/rejected-suggestions?sourceNoteId=${shortNameSource.id}`,
              headers,
            })
          )
            .json()
            .suggestions.some((item: any) => item.id === skipSuggestion.id),
          false,
        );
        const savedSkip = (await readAllRejectedSuggestions(storageService.root)).find(
          (item: any) => item.id === skipSuggestion.id,
        );
        assert.equal(savedSkip.identityResolution.choices[0].action, "skip");
        const skippedCatalog = await loadTrustedLtmSubjectCatalog(identityScope, storageService.root);
        const freshSkipped = prepareLtmSubjectIdentityContext({
          units: [skipUnit],
          catalog: skippedCatalog,
          scope: identityScope,
          mode: "roleplay",
        }).resolve({ units: [skipUnit], existingNotes: identityNotes as any });
        assert.equal(freshSkipped.droppedCandidates.length, 0);
        assert.equal(freshSkipped.units.length, 0);
        assert.equal(freshSkipped.skippedUnits, 1);
        const skippedAccounting = compileEvidenceUnitExtraction({
          unitResponse: { summary: "Skipped identity", units: [] },
          providerCandidates: 1,
          userSkippedUnits: freshSkipped.skippedUnits,
          sourceText: shortNameSource.sections.source.text,
          sourceNote: shortNameSource,
          existingNotes: identityNotes as any,
          scope: identityScope,
          modes: ["roleplay"],
          mode: "roleplay",
          sourceHash: sourceHashForLtmSourceNote(shortNameSource),
          skipStructuredBackfill: true,
        });
        assert.equal(skippedAccounting.accounting.userSkips, 1);
        assert.equal(skippedAccounting.accounting.validationRejections, 0);
        const otherScope = { chatId: "chat_other_identity_family", chatIds: ["chat_other_identity_family"] };
        const otherFamily = prepareLtmSubjectIdentityContext({
          units: [skipUnit],
          catalog: skippedCatalog,
          scope: otherScope,
          mode: "roleplay",
          sourceBackedNpcSourceText: shortNameSource.sections.source.text,
        }).resolve({ units: [skipUnit], existingNotes: [] });
        assert.equal(otherFamily.skippedUnits, 0, "a saved skip must not leak into another chat family");
        assert.equal(otherFamily.droppedCandidates.length, 1);

        const sameFirstNameCatalog = buildTrustedLtmSubjectCatalog({
          roster: [...roster, { kind: "character" as const, id: "char_alex_moreau", name: "Alex Moreau" }],
          notes: identityNotes as any,
          localSourceNotes: [shortNameSource],
        });
        const sameFirstName = prepareLtmSubjectIdentityContext({
          units: [alexUnit],
          catalog: sameFirstNameCatalog,
          scope: identityScope,
          mode: "roleplay",
          sourceBackedNpcSourceText: shortNameSource.sections.source.text,
          sourceBackedNpcSourceTitle: shortNameSource.title,
        }).resolve({ units: [alexUnit], existingNotes: identityNotes as any });
        assert.equal(sameFirstName.units.length, 0);
        assert.deepEqual(
          (sameFirstName.diagnostics[0]!.details as any).competingSubjectKeys.sort(),
          [alexKey, "character:char_alex_moreau"].sort(),
        );

        const invalidUnit = makeIdentityUnit("character_fact", ["Alex"], "Alex has an invalid review.");
        const invalidSuggestion = await addIdentitySuggestion(
          shortNameSource,
          identityScope,
          deriveDropped(invalidUnit),
        );
        const invalidBodies = [
          { choices: [] },
          { choices: [{ name: "Wrong", action: "skip" }] },
          { choices: [{ name: "Alex", action: "bind", subjectKey: "character:foreign_alex" }] },
          { choices: [{ name: "Alex", action: "bind", subjectKey: "local_character:other_family:alex" }] },
        ];
        for (const payload of invalidBodies) {
          const invalidResponse = await app.inject({
            method: "POST",
            url: `/api/long-term-memory/rejected-suggestions/${invalidSuggestion.id}/resolve-identity`,
            headers,
            payload,
          });
          assert.equal(invalidResponse.statusCode, 400, invalidResponse.body);
        }
        const missingSuggestionResponse = await app.inject({
          method: "POST",
          url: "/api/long-term-memory/rejected-suggestions/10000000-0000-4000-8000-000000000099/resolve-identity",
          headers,
          payload: { choices: [{ name: "Alex", action: "skip" }] },
        });
        assert.equal(missingSuggestionResponse.statusCode, 404, missingSuggestionResponse.body);
        const invalidRelationshipUnit = makeIdentityUnit(
          "relationship_state",
          ["Alex", "Sam"],
          "Alex and Sam remain distinct.",
        );
        const invalidRelationship = await addIdentitySuggestion(
          shortNameSource,
          identityScope,
          deriveDropped(invalidRelationshipUnit),
        );
        for (const payload of [
          { choices: [{ name: "Alex", action: "skip" }] },
          {
            choices: [
              { name: "Wrong", action: "skip" },
              { name: "Sam", action: "skip" },
            ],
          },
          {
            choices: [
              { name: "Alex", action: "bind", subjectKey: alexKey },
              { name: "Sam", action: "bind", subjectKey: alexKey },
            ],
          },
        ]) {
          const invalidResponse = await app.inject({
            method: "POST",
            url: `/api/long-term-memory/rejected-suggestions/${invalidRelationship.id}/resolve-identity`,
            headers,
            payload,
          });
          assert.equal(invalidResponse.statusCode, 400, invalidResponse.body);
        }
        for (const item of [invalidSuggestion, invalidRelationship]) {
          assert.equal(
            (await storageService.drafts.listDrafts()).some((draft: any) => draft.id === item.id),
            false,
          );
          assert.equal(
            (await readAllRejectedSuggestions(storageService.root)).find((saved: any) => saved.id === item.id)
              ?.identityResolution,
            undefined,
          );
        }
        const missingSource = {
          ...shortNameSource,
          id: "source_short_name_missing",
          title: "Missing short-name source",
        };
        const missingCandidate = makeIdentityUnit("character_fact", ["Alex"], "Alex from a missing source.");
        missingCandidate.sourceHash = sourceHashForLtmSourceNote(missingSource);
        const missingSuggestion = await addIdentitySuggestion(
          missingSource,
          identityScope,
          deriveDropped(missingCandidate, missingSource),
        );
        const missingResponse = await app.inject({
          method: "POST",
          url: `/api/long-term-memory/rejected-suggestions/${missingSuggestion.id}/resolve-identity`,
          headers,
          payload: { choices: [{ name: "Alex", action: "bind", subjectKey: alexKey }] },
        });
        assert.equal(missingResponse.statusCode, 409, missingResponse.body);
        const staleSource = {
          ...shortNameSource,
          id: "source_short_name_stale",
          title: "Stale short-name source",
        };
        await storageService.storage.createNote(staleSource);
        const staleCandidate = makeIdentityUnit("character_fact", ["Alex"], "Alex from a stale source.");
        staleCandidate.sourceHash = sourceHashForLtmSourceNote(staleSource);
        const staleSuggestion = await addIdentitySuggestion(
          staleSource,
          identityScope,
          deriveDropped(staleCandidate, staleSource),
        );
        await storageService.storage.updateNote(staleSource.id, { title: "Changed stale source" });
        const staleResponse = await app.inject({
          method: "POST",
          url: `/api/long-term-memory/rejected-suggestions/${staleSuggestion.id}/resolve-identity`,
          headers,
          payload: { choices: [{ name: "Alex", action: "bind", subjectKey: alexKey }] },
        });
        assert.equal(staleResponse.statusCode, 409, staleResponse.body);
        const scopedStaleSource = {
          ...shortNameSource,
          id: "source_short_name_scope_stale",
          title: "Scoped stale source",
        };
        await storageService.storage.createNote(scopedStaleSource);
        const scopedStaleCandidate = makeIdentityUnit("character_fact", ["Alex"], "Alex from a scope-stale source.");
        scopedStaleCandidate.sourceHash = sourceHashForLtmSourceNote(scopedStaleSource);
        const scopedStaleSuggestion = await addIdentitySuggestion(
          scopedStaleSource,
          identityScope,
          deriveDropped(scopedStaleCandidate, scopedStaleSource),
        );
        await storageService.storage.updateNote(scopedStaleSource.id, {
          scope: { chatId: "chat-scope-changed", chatIds: ["chat-scope-changed"] },
        });
        const scopedStaleResponse = await app.inject({
          method: "POST",
          url: `/api/long-term-memory/rejected-suggestions/${scopedStaleSuggestion.id}/resolve-identity`,
          headers,
          payload: { choices: [{ name: "Alex", action: "bind", subjectKey: alexKey }] },
        });
        assert.equal(scopedStaleResponse.statusCode, 409, scopedStaleResponse.body);
        for (const item of [missingSuggestion, staleSuggestion, scopedStaleSuggestion]) {
          assert.equal(
            (await storageService.drafts.listDrafts()).some((draft: any) => draft.id === item.id),
            false,
          );
          assert.equal(
            (await readAllRejectedSuggestions(storageService.root)).find((saved: any) => saved.id === item.id)
              ?.identityResolution,
            undefined,
          );
        }
        for (const item of [
          invalidSuggestion,
          invalidRelationship,
          missingSuggestion,
          staleSuggestion,
          scopedStaleSuggestion,
        ]) {
          const deleted = await app.inject({
            method: "DELETE",
            url: `/api/long-term-memory/rejected-suggestions/${item.id}`,
            headers,
          });
          assert.equal(deleted.statusCode, 200, deleted.body);
        }
        const pendingBeforeBackup = await app.inject({
          method: "GET",
          url: "/api/long-term-memory/rejected-suggestions",
          headers,
        });
        assert.equal(pendingBeforeBackup.statusCode, 200, pendingBeforeBackup.body);
        assert.equal(pendingBeforeBackup.json().total, 0);
        const backup = await app.inject({ method: "GET", url: "/api/long-term-memory/backup/export", headers });
        assert.equal(backup.statusCode, 200, backup.body);
        assert.equal(
          backup
            .json()
            .rejectedSuggestions.some((item: any) => item.id === alexSuggestion.id && item.identityResolution),
          true,
        );
        assert.equal(
          backup
            .json()
            .rejectedSuggestions.some(
              (item: any) => item.id === skipSuggestion.id && item.identityResolution.choices[0].action === "skip",
            ),
          true,
        );
        const isolatedRoot = await mkdtemp(join(tmpdir(), "marinara-ltm-identity-backup-"));
        try {
          const { replaceLongTermMemoryData } =
            await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/persistence/backup-restore.ts");
          await replaceLongTermMemoryData(backup.json(), isolatedRoot);
          assert.equal((await listRejectedSuggestions({}, isolatedRoot)).length, 0);
          const restoredChoices = await readAllRejectedSuggestions(isolatedRoot);
          assert.equal(
            restoredChoices.some((item: any) => item.id === skipSuggestion.id),
            true,
          );
          assert.equal(
            restoredChoices.find((item: any) => item.id === skipSuggestion.id).identityResolution.choices[0].action,
            "skip",
          );
          const restoredCatalog = await loadTrustedLtmSubjectCatalog(identityScope, isolatedRoot);
          const restoredSkip = prepareLtmSubjectIdentityContext({
            units: [skipUnit],
            catalog: restoredCatalog,
            scope: identityScope,
            mode: "roleplay",
          }).resolve({ units: [skipUnit], existingNotes: [] });
          assert.equal(
            restoredSkip.skippedUnits,
            1,
            "restored decisions must affect fresh extraction, not just round-trip as JSON",
          );
        } finally {
          await rm(isolatedRoot, { recursive: true, force: true });
        }
        // A remembered choice is undone with the normal Delete: the record and its still-pending
        // recovery draft go, an accepted draft stays, and a fresh extraction asks again.
        const resolvedListing = await app.inject({
          method: "GET",
          url: `/api/long-term-memory/rejected-suggestions?includeResolved=true&sourceNoteId=${shortNameSource.id}`,
          headers,
        });
        assert.equal(resolvedListing.statusCode, 200, resolvedListing.body);
        assert.equal(
          resolvedListing
            .json()
            .suggestions.some((item: any) => item.id === skipSuggestion.id && item.identityResolution),
          true,
          "resolved choices must be listable for management",
        );
        // Every saved choice for "Alex" must go so the name has nothing left to reuse.
        for (const resolvedId of [
          pendingSuggestion.id,
          skipSuggestion.id,
          alexSuggestion.id,
          relationshipSuggestion.id,
        ]) {
          const deletedChoice = await app.inject({
            method: "DELETE",
            url: `/api/long-term-memory/rejected-suggestions/${resolvedId}`,
            headers,
          });
          assert.deepEqual(deletedChoice.json(), { deleted: true, id: resolvedId });
        }
        assert.equal(
          await storageService.drafts.getDraft(pendingDraftId),
          null,
          "deleting a saved choice must remove its still-pending recovery draft",
        );
        assert.notEqual(
          (await storageService.drafts.getDraft(alexBind.json().draft.id))?.status ?? "pending",
          "pending",
          "an accepted recovery draft is history and must survive",
        );
        const afterForgetCatalog = await loadTrustedLtmSubjectCatalog(identityScope, storageService.root);
        const afterForget = prepareLtmSubjectIdentityContext({
          units: [skipUnit],
          catalog: afterForgetCatalog,
          scope: identityScope,
          mode: "roleplay",
        }).resolve({ units: [skipUnit], existingNotes: identityNotes as any });
        assert.equal(afterForget.skippedUnits, 0, "a forgotten skip must not skip the unit");
        assert.equal(afterForget.droppedCandidates.length, 1, "a forgotten choice must re-surface review again");
        const repeatDelete = await app.inject({
          method: "DELETE",
          url: `/api/long-term-memory/rejected-suggestions/${skipSuggestion.id}`,
          headers,
        });
        assert.deepEqual(repeatDelete.json(), { deleted: false, id: skipSuggestion.id });
        // A recovery draft that a newer extraction superseded, or that was already accepted, stays
        // on disk when its saved choice is deleted. Re-resolving the same re-extracted candidate
        // must not be blocked by that leftover draft, so the draft needs its own id.
        const beaconUnit = makeIdentityUnit("character_fact", ["Alex"], "Alex rebuilds the beacon.");
        const beaconSuggestion = await addIdentitySuggestion(shortNameSource, identityScope, deriveDropped(beaconUnit));
        const beaconBind = await app.inject({
          method: "POST",
          url: `/api/long-term-memory/rejected-suggestions/${beaconSuggestion.id}/resolve-identity`,
          headers,
          payload: { choices: [{ name: "Alex", action: "bind", subjectKey: alexKey }] },
        });
        assert.equal(beaconBind.statusCode, 200, beaconBind.body);
        const beaconDraftId = beaconBind.json().draft.id;
        await storageService.drafts.createDraft({
          source: { sourceNoteId: shortNameSource.id, chatId: identityScope.chatId },
          scope: identityScope,
          modes: ["roleplay"],
          response: { summary: "A newer extraction", mutations: [] },
        });
        assert.equal((await storageService.drafts.getDraft(beaconDraftId)).status, "superseded");
        const deletedBeaconChoice = await app.inject({
          method: "DELETE",
          url: `/api/long-term-memory/rejected-suggestions/${beaconSuggestion.id}`,
          headers,
        });
        assert.deepEqual(deletedBeaconChoice.json(), { deleted: true, id: beaconSuggestion.id });
        assert.equal(
          (await storageService.drafts.getDraft(beaconDraftId)).status,
          "superseded",
          "a non-pending recovery draft is history and must survive",
        );
        const reExtractedBeacon = await addIdentitySuggestion(
          shortNameSource,
          identityScope,
          deriveDropped(beaconUnit),
        );
        assert.equal(reExtractedBeacon.id, beaconSuggestion.id, "the same candidate keeps its suggestion id");
        const reResolvedBeacon = await app.inject({
          method: "POST",
          url: `/api/long-term-memory/rejected-suggestions/${reExtractedBeacon.id}/resolve-identity`,
          headers,
          payload: { choices: [{ name: "Alex", action: "bind", subjectKey: alexKey }] },
        });
        assert.equal(reResolvedBeacon.statusCode, 200, reResolvedBeacon.body);
        assert.notEqual(
          reResolvedBeacon.json().draft.id,
          reExtractedBeacon.id,
          "a recovery draft must not reuse the rejected-suggestion id",
        );
        await storageService.storage.deleteNotesPermanently([
          "char_short_name_alex_memory",
          "char_short_name_sam_memory",
        ]);
        chats.splice(chats.indexOf(shortNameChat), 1);
        shortNameRosterEnabled = false;
      }
      const observatoryFamilyId = "group_observatory_branches_37a983fd32de";
      const archiveChatFamilyId = "chat_chat_b_58689bbec408";
      await storageService.storage.createNote({
        id: "char_local_mara_group",
        title: "Mara",
        type: "character",
        status: "active",
        modes: ["roleplay"],
        scope: { groupId: "observatory-branches", groupIds: ["observatory-branches"] },
        tags: [],
        keywords: [],
        links: [],
        subjects: [
          {
            key: `local_character:${observatoryFamilyId}:mara`,
            ref: { kind: "local_character", id: `${observatoryFamilyId}:mara` },
          },
        ],
        sections: {
          facts: { text: "Mara belongs to the Observatory roleplay family.", updatedAt: "2026-07-17T00:00:00.000Z" },
        },
      });
      await storageService.storage.createNote({
        id: "char_local_mara_chat",
        title: "Mara",
        type: "character",
        status: "active",
        modes: ["roleplay"],
        scope: { chatId: "chat-b", chatIds: ["chat-b"] },
        tags: [],
        keywords: [],
        links: [],
        subjects: [
          {
            key: `local_character:${archiveChatFamilyId}:mara`,
            ref: { kind: "local_character", id: `${archiveChatFamilyId}:mara` },
          },
        ],
        sections: {
          facts: { text: "Mara belongs to the Archive roleplay family.", updatedAt: "2026-07-17T00:00:00.000Z" },
        },
      });
      const rejectedGameLocal = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes",
        headers,
        payload: {
          id: "char_local_game_rejected",
          title: "Mara",
          type: "character",
          status: "active",
          modes: ["game"],
          scope: { groupId: "observatory-branches", groupIds: ["observatory-branches"] },
          tags: [],
          keywords: [],
          links: [],
          subjects: [
            {
              key: `local_character:${observatoryFamilyId}:mara`,
              ref: { kind: "local_character", id: `${observatoryFamilyId}:mara` },
            },
          ],
          sections: {
            facts: { text: "Mara must remain Roleplay-only.", updatedAt: "2026-07-17T00:00:00.000Z" },
          },
        },
      });
      assert.equal(rejectedGameLocal.statusCode, 400, rejectedGameLocal.body);
      const rejectedCrossFamilyPatch = await app.inject({
        method: "PATCH",
        url: "/api/long-term-memory/notes/char_local_mara_group",
        headers,
        payload: {
          subjects: [
            {
              key: `local_character:${archiveChatFamilyId}:mara`,
              ref: { kind: "local_character", id: `${archiveChatFamilyId}:mara` },
            },
          ],
        },
      });
      assert.equal(rejectedCrossFamilyPatch.statusCode, 400, rejectedCrossFamilyPatch.body);
      const rejectedBulkFamilyExpansion = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/batch",
        headers,
        payload: { noteIds: ["char_local_mara_group"], addScope: { groupIds: ["archive-family"] } },
      });
      assert.equal(rejectedBulkFamilyExpansion.statusCode, 400, rejectedBulkFamilyExpansion.body);
      await storageService.storage.createNote({
        id: "world_transfer_derived_parent",
        type: "world",
        status: "active",
        modes: ["roleplay"],
        scope: { groupId: "observatory-branches", groupIds: ["observatory-branches"] },
        tags: [],
        keywords: [],
        links: [],
        sections: { facts: { text: "A derived transfer parent.", updatedAt: "2026-07-17T00:00:00.000Z" } },
      });
      await storageService.storage.createNote({
        id: "char_transfer_derived_local",
        title: "Mara",
        type: "character",
        status: "active",
        modes: ["roleplay"],
        scope: { chatId: "chat-b", chatIds: ["chat-b"] },
        tags: [],
        keywords: [],
        links: [{ relation: "extracted_from", target: "world_transfer_derived_parent" }],
        subjects: [
          {
            key: `local_character:${archiveChatFamilyId}:mara`,
            ref: { kind: "local_character", id: `${archiveChatFamilyId}:mara` },
          },
        ],
        sections: { facts: { text: "A derived local character.", updatedAt: "2026-07-17T00:00:00.000Z" } },
      });
      const rejectedDerivedTransfer = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/transfer",
        headers,
        payload: {
          requestedNoteIds: ["world_transfer_derived_parent"],
          derivedNoteIds: ["char_transfer_derived_local"],
          applyNoteIds: ["world_transfer_derived_parent", "char_transfer_derived_local"],
          mode: "copy",
          destinationChatId: "chat-a",
        },
      });
      assert.equal(rejectedDerivedTransfer.statusCode, 400, rejectedDerivedTransfer.body);
      assert.deepEqual((await storageService.storage.getNote("world_transfer_derived_parent"))?.scope, {
        groupId: "observatory-branches",
        groupIds: ["observatory-branches"],
      });
      await storageService.storage.deleteNotesPermanently([
        "world_transfer_derived_parent",
        "char_transfer_derived_local",
      ]);
      const rejectedTransferCrossFamily = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/transfer",
        headers,
        payload: {
          requestedNoteIds: ["char_local_mara_group"],
          derivedNoteIds: [],
          applyNoteIds: ["char_local_mara_group"],
          mode: "copy",
          destinationChatId: "chat-b",
        },
      });
      assert.equal(rejectedTransferCrossFamily.statusCode, 400, rejectedTransferCrossFamily.body);
      await storageService.storage.createNote({
        id: "world_professor_mari_group",
        type: "world",
        status: "active",
        modes: ["roleplay"],
        scope: { groupId: "professor-mari-only" },
        tags: [],
        keywords: [],
        links: [],
        sections: {
          facts: {
            text: "Professor Mari's group must not be a scope target.",
            updatedAt: "2026-07-17T00:00:00.000Z",
          },
        },
      });
      const scopeTargets = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/scope-targets?chatId=chat-a",
        headers,
      });
      assert.equal(scopeTargets.statusCode, 200, scopeTargets.body);
      assert.deepEqual(scopeTargets.json().currentScope.chatIds, ["chat-a"]);
      assert.equal(
        scopeTargets.json().chats.some((chat: any) => chat.id === "chat-a"),
        true,
      );
      assert.deepEqual(
        scopeTargets
          .json()
          .groups.find((group: any) => group.id === "observatory-branches")
          ?.chatIds.sort(),
        ["chat-a"],
      );
      assert.equal(
        scopeTargets.json().groups.some((group: any) => group.id === "professor-mari-only"),
        false,
      );
      assert.equal(
        scopeTargets.json().chats.some((chat: any) => chat.id === "game-empty"),
        false,
      );
      assert.equal(
        scopeTargets
          .json()
          .characters.some((character: any) => character.id === "character-mara" && character.label === "Mara"),
        true,
        JSON.stringify(scopeTargets.json().characters),
      );
      assert.deepEqual(scopeTargets.json().localCharacters, []);
      const localCharacters = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/local-characters?chatId=chat-a",
        headers,
      });
      assert.equal(localCharacters.statusCode, 200, localCharacters.body);
      assert.equal(
        localCharacters.json().some((character: any) => character.id === `${observatoryFamilyId}:mara`),
        true,
      );
      assert.equal(
        localCharacters.json().some((character: any) => character.id === `${archiveChatFamilyId}:mara`),
        false,
      );
      const gameScopeTargets = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/scope-targets?chatId=game-a&includeAllChats=true",
        headers,
      });
      assert.equal(gameScopeTargets.statusCode, 200, gameScopeTargets.body);
      assert.deepEqual(gameScopeTargets.json().localCharacters, []);
      const gameLocalCharacters = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/local-characters?chatId=game-a&includeAllChats=true",
        headers,
      });
      assert.equal(gameLocalCharacters.statusCode, 200, gameLocalCharacters.body);
      assert.deepEqual(gameLocalCharacters.json(), []);
      const activeChatScopePreview = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/preview",
        headers,
        payload: {
          source: "chats",
          limit: 10,
          scope: {
            chatId: "chat-a",
            chatIds: ["chat-a"],
            characterIds: ["character-mara"],
          },
        },
      });
      assert.equal(activeChatScopePreview.statusCode, 200, activeChatScopePreview.body);
      assert.equal(
        activeChatScopePreview.json().samples.some((sample: any) => sample.sourceId === "chat-a:summary-a"),
        true,
      );
      assert.equal(
        activeChatScopePreview.json().samples.some((sample: any) => sample.sourceId === "chat-b:summary-b"),
        false,
        "an active chat scope must not include another chat that only shares its character",
      );
      assert.deepEqual(activeChatScopePreview.json().totals, { matches: 1, ready: 1, imported: 0 });
      const searchedChatPreview = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/preview",
        headers,
        payload: { source: "chats", limit: 10, query: "observatory" },
      });
      assert.equal(searchedChatPreview.statusCode, 200, searchedChatPreview.body);
      assert.equal(searchedChatPreview.json().totals.matches, 2, searchedChatPreview.body);
      assert.equal(searchedChatPreview.json().truncated, false);
      const sourceDetails = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-details",
        headers,
        payload: {
          source: "chats",
          sourceIds: ["chat-a:summary-a", "missing-summary"],
          sourceScope: { chatId: "chat-a" },
          mode: "roleplay",
        },
      });
      assert.equal(sourceDetails.statusCode, 200, sourceDetails.body);
      assert.match(sourceDetails.json().details[0].content, /Mara seals the observatory gate/u);
      assert.deepEqual(sourceDetails.json().missingSourceIds, ["missing-summary"]);
      // #2731: "Hide from list" covers chat messages, chat summaries and characters, at most 100 rows a request.
      const sourceVisibility = (payload: Record<string, unknown>) =>
        app.inject({ method: "POST", url: "/api/long-term-memory/import/source-visibility", headers, payload });
      for (const payload of [
        { source: "lorebooks", sourceIds: ["book:entry"], hidden: true },
        { source: "chats", sourceIds: Array.from({ length: 101 }, (_, index) => `chat-a:s-${index}`), hidden: true },
      ]) {
        const rejected = await sourceVisibility(payload);
        assert.equal(rejected.statusCode, 400, rejected.body);
        assert.equal(rejected.json().code, "ltm_invalid_request", rejected.body);
      }
      const hideSummary = await sourceVisibility({ source: "chats", sourceIds: ["chat-a:summary-a"], hidden: true });
      assert.equal(hideSummary.statusCode, 200, hideSummary.body);
      assert.deepEqual(hideSummary.json(), { source: "chats", hidden: true, changed: 1 });
      // The preview's hidden split is proven in the source-pagination regression.
      const showSummary = await sourceVisibility({ source: "chats", sourceIds: ["chat-a:summary-a"], hidden: false });
      assert.deepEqual(showSummary.json(), { source: "chats", hidden: false, changed: 1 });
      assert.equal(
        scopeTargets.json().characters.some((character: any) => character.id === "character-nyra"),
        false,
      );
      const storagePrototype = Object.getPrototypeOf(storageService.storage);
      const originalListNotes = storagePrototype.listNotes;
      let scopeTargetListNotes = 0;
      storagePrototype.listNotes = async function (...args: any[]) {
        scopeTargetListNotes += 1;
        return originalListNotes.apply(this, args);
      };
      let allScopeTargets: any;
      try {
        allScopeTargets = await app.inject({
          method: "GET",
          url: "/api/long-term-memory/scope-targets?chatId=chat-a&includeAllChats=true",
          headers,
        });
      } finally {
        storagePrototype.listNotes = originalListNotes;
      }
      assert.equal(scopeTargetListNotes, 1, "all-chat scope targets must reuse the route's note snapshot");
      assert.equal(allScopeTargets.statusCode, 200, allScopeTargets.body);
      assert.equal(
        allScopeTargets.json().chats.some((chat: any) => chat.id === "game-empty"),
        true,
      );
      assert.deepEqual(allScopeTargets.json().personas, [
        { id: "persona-a", label: "Kira Luna", comment: "Space explorer" },
        { id: "persona-b", label: "Kira Luna", comment: "Private detective" },
      ]);
      assert.equal(
        allScopeTargets.json().chats.some((chat: any) => chat.id === "chat-professor-mari"),
        false,
      );
      assert.equal(
        allScopeTargets.json().characters.some((character: any) => character.id === "__professor_mari__"),
        false,
      );
      assert.equal(
        allScopeTargets
          .json()
          .characters.some((character: any) => character.id === "character-nyra" && character.label === "Nyra"),
        true,
      );
      assert.deepEqual(
        allScopeTargets
          .json()
          .characters.filter((character: any) => character.id.startsWith("character-rin"))
          .map((character: any) => [character.label, character.name]),
        [
          ["Rin", "Rin"],
          ["Rin (1)", "Rin"],
        ],
        "cards that share a name are numbered for the pickers and keep their plain name",
      );
      assert.deepEqual(allScopeTargets.json().localCharacters, []);
      assert.equal(
        [...allScopeTargets.json().characters, ...allScopeTargets.json().personas].some(
          (target: any) => target.label === "Game NPC",
        ),
        false,
      );
      const allLocalCharacters = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/local-characters?chatId=chat-a&includeAllChats=true",
        headers,
      });
      assert.equal(allLocalCharacters.statusCode, 200, allLocalCharacters.body);
      assert.equal(
        allLocalCharacters.json().some((character: any) => character.id === `${archiveChatFamilyId}:mara`),
        true,
        JSON.stringify(allLocalCharacters.json()),
      );
      assert.equal(
        allLocalCharacters.json().some((character: any) => character.label === "Game NPC"),
        false,
        JSON.stringify(allLocalCharacters.json()),
      );
      const allLocalCharactersWithoutChat = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/local-characters?includeAllChats=true",
        headers,
      });
      assert.equal(allLocalCharactersWithoutChat.statusCode, 200, allLocalCharactersWithoutChat.body);
      assert.equal(
        allLocalCharactersWithoutChat.json().some((character: any) => character.id === `${archiveChatFamilyId}:mara`),
        true,
        JSON.stringify(allLocalCharactersWithoutChat.json()),
      );
      // The list the Memories page opens with: people of saved memories, without everyone the source notes name.
      await storageService.storage.createNote({
        id: "source_names_only",
        type: "source",
        status: "active",
        modes: ["roleplay"],
        scope: { chatId: "chat-b", chatIds: ["chat-b"] },
        tags: ["source_summary"],
        keywords: [],
        links: [],
        provenance: { kind: "chat_summary", sourceId: "chat-b", entryId: "names-only" },
        sections: { source: { text: "Tobias Wren waits at the docks.", updatedAt: "2026-07-17T00:00:00.000Z" } },
      });
      const localCharacterList = async (extra = "") => {
        const answer = await app.inject({
          method: "GET",
          url: `/api/long-term-memory/local-characters?includeAllChats=true${extra}`,
          headers,
        });
        assert.equal(answer.statusCode, 200, answer.body);
        return answer.json() as Array<{ id: string; label: string }>;
      };
      const tobias = (await localCharacterList()).find((character) => character.label === "Tobias Wren");
      assert.ok(tobias);
      assert.deepEqual(await localCharacterList("&savedOnly=true"), allLocalCharactersWithoutChat.json());
      // An archived memory names nobody, so the person it is about keeps the name a source of their chat gives, also
      // when they were picked by hand and the memory has no link to that source.
      await storageService.storage.createNote({
        id: "char_archived_tobias",
        title: "Tobias Wren",
        type: "character",
        status: "archived",
        modes: ["roleplay"],
        scope: { chatId: "chat-b", chatIds: ["chat-b"] },
        tags: [],
        keywords: [],
        links: [],
        subjects: [{ key: `local_character:${tobias.id}`, ref: { kind: "local_character", id: tobias.id } }],
        sections: { facts: { text: "Tobias Wren waits at the docks.", updatedAt: "2026-07-17T00:00:00.000Z" } },
      });
      assert.deepEqual(
        (await localCharacterList("&savedOnly=true")).find((character) => character.id === tobias.id),
        tobias,
      );
      await storageService.storage.deleteNotesPermanently(["char_archived_tobias"]);
      await storageService.storage.deleteNotesPermanently(["source_names_only"], {
        retractExtracted: true,
        lineageSourceNoteId: "source_names_only",
        expectedLineageNoteIds: ["source_names_only"],
      });
      const unknownChatLocalCharacters = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/local-characters?chatId=missing-chat&includeAllChats=true",
        headers,
      });
      assert.equal(unknownChatLocalCharacters.statusCode, 200, unknownChatLocalCharacters.body);
      assert.deepEqual(unknownChatLocalCharacters.json(), []);
      assert.deepEqual(
        allScopeTargets.json().groups.find((group: any) => group.id === "observatory-branches"),
        {
          id: "observatory-branches",
          label: "Observatory",
          chatIds: ["chat-a", "game-a"],
        },
      );
      assert.equal(
        allScopeTargets
          .json()
          .chats.some((chat: any) => chat.id === "chat-renamed-branch" && chat.label === "Final Branch"),
        true,
        JSON.stringify(allScopeTargets.json().chats),
      );
      assert.deepEqual(
        allScopeTargets.json().groups.find((group: any) => group.id === "renamed-branch-family"),
        {
          id: "renamed-branch-family",
          label: "Final Branch",
          chatIds: ["chat-renamed-branch"],
        },
      );
      const chatTargets = new Map<string, any>(allScopeTargets.json().chats.map((chat: any) => [chat.id, chat]));
      const branchPlaces = [
        "chat-dragon",
        "chat-dragon-branch-1",
        "chat-dragon-branch-2",
        "chat-dragon-named-branch",
        "chat-lone-branch",
        "deleted-session-branch",
        "session-1",
        "session-2",
        "session-1-branch",
      ].map((id) => {
        const place = chatTargets.get(id)?.branchPlace;
        return [id, place ? `${place.chat} - ${place.label}` : null];
      });
      assert.deepEqual(
        Object.fromEntries(branchPlaces),
        {
          "chat-dragon": null,
          "chat-dragon-branch-1": "Dragon Story (1) - New Branch",
          "chat-dragon-branch-2": "Dragon Story (1) - New Branch 3",
          "chat-dragon-named-branch": "Dragon Story (1) - New Branch 2",
          "chat-lone-branch": null,
          "deleted-session-branch": null,
          "session-1": null,
          "session-2": null,
          "session-1-branch": "Quest — Session 1 - New Branch",
        },
        "a branch carries the chat it was made from and is numbered within it; a game session is not a branch",
      );
      const branchLabels = [...chatTargets.values()]
        .filter((chat) => chat.chatName === "New Branch")
        .map((chat) => chat.label);
      assert.equal(new Set(branchLabels).size, 4, "a label shown without its chat still tells unnamed branches apart");
      const dragonFamily = allScopeTargets.json().groups.find((group: any) => group.id === "dragon-family");
      assert.match(dragonFamily?.label, /^New Branch/u, "other lists keep the group's earlier name");
      for (const [groupId, branchId, name] of [
        ["dragon-family", "chat-dragon-branch-1", "Dragon Story (1)"],
        ["a-dragon-family", "chat-dragon-twin-branch", "Dragon Story (2)"],
      ]) {
        const group = allScopeTargets.json().groups.find((candidate: any) => candidate.id === groupId);
        assert.equal(group?.placeLabel ?? group?.label, name, "the Vault names a group after its chat");
        assert.equal(chatTargets.get(branchId!)?.branchPlace?.chat, name, "a branch gives its chat the group's name");
      }
      // Without all chats, the twin's branch is listed but the twin is not, while a memory lists the other "Dragon Story".
      storagePrototype.listNotes = async function (...args: any[]) {
        const notes = await originalListNotes.apply(this, args);
        return [...notes, { ...notes[0], id: "note_dragon_place", scope: { chatIds: ["chat-dragon"] } }];
      };
      let fewScopeTargets: any;
      try {
        fewScopeTargets = await app.inject({
          method: "GET",
          url: "/api/long-term-memory/scope-targets?chatId=chat-dragon-twin-branch",
          headers,
        });
      } finally {
        storagePrototype.listNotes = originalListNotes;
      }
      assert.equal(fewScopeTargets.statusCode, 200, fewScopeTargets.body);
      const fewChats = new Map<string, any>(fewScopeTargets.json().chats.map((chat: any) => [chat.id, chat]));
      const twinGroup = fewScopeTargets.json().groups.find((group: any) => group.id === "a-dragon-family");
      assert.equal(fewChats.has("chat-dragon-twin"), false, "the twin itself is not listed");
      assert.equal(fewChats.get("chat-dragon")?.label, "Dragon Story");
      assert.deepEqual(
        [fewChats.get("chat-dragon-twin-branch")?.branchPlace?.chat, twinGroup?.placeLabel ?? twinGroup?.label],
        ["Dragon Story (1)", "Dragon Story (1)"],
        "a chat that is not listed has one name on its branches and its group, and shares it with no listed chat",
      );
      assert.equal(
        allScopeTargets.json().groups.some((group: any) => group.id === "professor-mari-only"),
        false,
      );
      await storageService.storage.deleteNotesPermanently(["char_local_mara_group", "char_local_mara_chat"]);
      const professorMariCharacterPreview = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/preview",
        headers,
        payload: { source: "characters", limit: 10 },
      });
      assert.equal(professorMariCharacterPreview.statusCode, 200);
      assert.equal(
        professorMariCharacterPreview.json().samples.some((sample: any) => sample.sourceId === "__professor_mari__"),
        false,
      );
      assert.equal(
        professorMariCharacterPreview.json().samples.some((sample: any) => sample.sourceId === "character-mara"),
        true,
      );
      const professorMariCharacterImport = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "characters",
          sourceIds: ["__professor_mari__"],
          extract: false,
        },
      });
      assert.equal(professorMariCharacterImport.statusCode, 200);
      assert.deepEqual(professorMariCharacterImport.json().missingSourceIds, ["__professor_mari__"]);
      assert.equal(professorMariCharacterImport.json().imported.length, 0);
      assert.equal(
        (await storageService.storage.listNotes({ type: "source" })).some(
          (note: any) => note.provenance?.sourceId === "__professor_mari__",
        ),
        false,
      );
      const professorMariChatPreview = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/preview",
        headers,
        payload: { source: "chats", limit: 10 },
      });
      assert.equal(professorMariChatPreview.statusCode, 200);
      assert.equal(
        professorMariChatPreview
          .json()
          .samples.some((sample: any) => sample.sourceId === "chat-professor-mari:summary-mari"),
        false,
      );
      assert.equal(
        professorMariChatPreview.json().samples.some((sample: any) => sample.sourceId === "chat-a:summary-a"),
        true,
      );
      const professorMariChatImport = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "chats",
          sourceIds: ["chat-professor-mari:summary-mari"],
          extract: false,
        },
      });
      assert.equal(professorMariChatImport.statusCode, 200);
      assert.deepEqual(professorMariChatImport.json().missingSourceIds, ["chat-professor-mari:summary-mari"]);
      assert.equal(professorMariChatImport.json().imported.length, 0);
      for (const note of [
        {
          id: "world_scope_character",
          scope: { characterIds: ["character-mara"] },
        },
        {
          id: "world_scope_chat",
          scope: {
            chatId: "chat-b",
            chatIds: ["chat-b"],
          },
        },
        {
          id: "world_scope_group",
          scope: {
            groupId: "observatory-branches",
            chatId: "chat-a",
            chatIds: ["chat-a", "game-a"],
            characterIds: ["character-mara"],
          },
        },
        {
          id: "world_scope_branch",
          scope: {
            chatId: "game-a",
            chatIds: ["game-a"],
            characterIds: ["character-mara"],
          },
        },
        {
          id: "world_scope_other_character",
          scope: {
            chatId: "chat-a",
            chatIds: ["chat-a"],
            characterIds: ["character-nyra"],
          },
        },
      ]) {
        await storageService.storage.createNote({
          ...note,
          type: "world",
          status: "active",
          modes: ["roleplay"],
          tags: [],
          keywords: [],
          links: [],
          sections: { facts: { text: note.id, updatedAt: "2026-07-17T00:00:00.000Z" } },
        });
      }
      const characterAllChats = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/notes?scopeChatIds=chat-a,game-a,chat-b&scopeCharacterIds=character-mara&includeGlobal=false",
        headers,
      });
      assert.deepEqual(
        characterAllChats
          .json()
          .map((note: any) => note.id)
          .sort(),
        [
          "world_route_fixture",
          "world_scope_branch",
          "world_scope_character",
          "world_scope_chat",
          "world_scope_group",
          "world_scope_other_character",
        ].sort(),
      );
      await storageService.storage.createNote({
        id: "world_character_persona_scoped",
        type: "world",
        status: "active",
        modes: ["roleplay"],
        scope: {
          chatId: "chat-a",
          chatIds: ["chat-a"],
          characterIds: ["character-mara"],
          personaId: "persona-fixture",
        },
        tags: [],
        keywords: [],
        links: [],
        sections: {
          facts: {
            text: "Character filtering does not require a selected persona.",
            updatedAt: "2026-07-17T00:00:00.000Z",
          },
        },
      });
      const characterWithoutPersona = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/notes?scopeChatIds=chat-a&scopeCharacterIds=character-mara&includeGlobal=false",
        headers,
      });
      assert.equal(
        characterWithoutPersona.json().some((note: any) => note.id === "world_character_persona_scoped"),
        true,
      );
      assert.equal(new Set(characterAllChats.json().map((note: any) => note.id)).size, characterAllChats.json().length);
      await storageService.storage.createNote({
        id: "char_mara",
        type: "character",
        status: "active",
        modes: ["roleplay"],
        scope: { characterIds: ["character-mara"] },
        tags: [],
        keywords: [],
        links: [],
        sections: {
          persona: {
            text: "Mara's unscoped character memory is selected by character ID.",
            updatedAt: "2026-07-17T00:00:00.000Z",
          },
        },
      });
      const characterMemory = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/notes?scopeCharacterIds=character-mara&includeGlobal=false",
        headers,
      });
      assert.equal(
        characterMemory.json().some((note: any) => note.id === "char_mara"),
        true,
      );
      const characterAllBranches = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/notes?scopeChatIds=chat-a,game-a&scopeGroupId=observatory-branches&scopeCharacterIds=character-mara&includeGlobal=false",
        headers,
      });
      assert.deepEqual(
        characterAllBranches
          .json()
          .map((note: any) => note.id)
          .sort(),
        [
          "char_mara",
          "world_character_persona_scoped",
          "world_route_fixture",
          "world_scope_branch",
          "world_scope_character",
          "world_scope_group",
          "world_scope_other_character",
        ].sort(),
      );
      const selectedBranch = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/notes?scopeChatIds=game-a&scopeGroupId=observatory-branches&scopeCharacterIds=character-mara&includeGlobal=false",
        headers,
      });
      assert.deepEqual(
        selectedBranch
          .json()
          .map((note: any) => note.id)
          .sort(),
        [
          "char_mara",
          "world_character_persona_scoped",
          "world_scope_branch",
          "world_scope_character",
          "world_scope_group",
        ].sort(),
      );
      await storageService.storage.deleteNotesPermanently(["char_mara"]);
      const previousChatMetadata = chats[0].metadata;
      const previousChatCharacterIds = chats[0].characterIds;
      const characterScopeSentinel = "world_search_character_scope_sentinel";
      const groupScopeSentinel = "world_search_group_scope_sentinel";
      await storageService.storage.createNote({
        id: characterScopeSentinel,
        type: "world",
        status: "active",
        modes: ["roleplay"],
        scope: { characterIds: ["character-nyra"] },
        tags: [],
        keywords: ["nyra-scope-sentinel"],
        links: [],
        sections: {
          facts: {
            text: "Nyra-only scope sentinel must not enter Mara search results.",
            updatedAt: "2026-07-17T00:00:00.000Z",
          },
        },
      });
      try {
        chats[0].characterIds = ["character-mara", "character-nyra"];
        chats[0].metadata = {
          ...previousChatMetadata,
          longTermMemoryRecallStyle: "custom",
          longTermMemoryBudgetTokens: 512,
          longTermMemoryScoreThreshold: 0,
          longTermMemoryIncludeResolved: true,
          longTermMemoryRecallPreamble: "Recall test preview",
          longTermMemorySemanticWeight: 0,
          longTermMemoryLexicalWeight: 0.6,
          longTermMemoryGraphWeight: 0,
          longTermMemoryKeywordWeight: 0.4,
        };
        const recallQuery = "cobalt observatory";
        const recallScope = {
          chatId: "chat-a",
          chatIds: ["chat-a"],
          groupId: "observatory-branches",
          groupIds: ["observatory-branches"],
          characterIds: ["character-mara"],
        };
        const searched = await app.inject({
          method: "POST",
          url: "/api/long-term-memory/search",
          headers,
          payload: { queryText: recallQuery, scope: recallScope },
        });
        assert.equal(searched.statusCode, 200, searched.body);
        const searchResult = searched.json();
        assert.equal(searchResult.chunks[0]?.chunk.noteId, "world_route_fixture");
        const characterScopedSearch = await app.inject({
          method: "POST",
          url: "/api/long-term-memory/search",
          headers,
          payload: {
            queryText: "nyra-scope-sentinel",
            scope: {
              chatId: "chat-a",
              chatIds: ["chat-a"],
              characterIds: ["character-mara"],
            },
          },
        });
        assert.equal(characterScopedSearch.statusCode, 200, characterScopedSearch.body);
        assert.equal(
          characterScopedSearch
            .json()
            .chunks.some((candidate: any) => candidate.chunk.noteId === characterScopeSentinel),
          false,
          "chat characters must not widen an explicit character scope",
        );
        chats[0].characterIds = previousChatCharacterIds;
        const turnRecall = await prepareGenerationLongTermMemory({
          root: storageService.storage.root,
          chatId: "chat-a",
          chatMode: "roleplay",
          characterIds: ["character-mara"],
          messages: [{ role: "user", content: recallQuery }],
          debugMode: true,
        });
        assert.ok(turnRecall, "the same chat query and scope must produce a turn recall");
        assert.deepEqual(
          searchResult.chunks.map((candidate: any) => candidate.chunk.noteId),
          turnRecall?.receipt.artifact.chunks.map((candidate: any) => candidate.chunk.noteId),
          "search defaults must select the memories the same chat turn injects",
        );
        assert.deepEqual(searchResult.recallSettings, {
          mode: "roleplay",
          recallStyle: "custom",
          maxTokens: 512,
          scoreThreshold: 0,
          includeResolved: true,
          weights: { semanticWeight: 0, lexicalWeight: 0.6, graphWeight: 0, keywordWeight: 0.4 },
        });
        assert.equal(searchResult.maxTokens, 512 - searchResult.promptOverheadTokens);
        assert.equal(searchResult.promptBudgetTokens, 512);
        assert.ok(searchResult.promptOverheadTokens > 0);
        assert.ok(searchResult.chunks.every((candidate: any) => typeof candidate.estimatedTokens === "number"));

        // A scope that only names the chat must recall the chat's group memories like a turn does.
        await storageService.storage.createNote({
          id: groupScopeSentinel,
          type: "world",
          status: "active",
          modes: ["roleplay"],
          scope: { groupId: "observatory-branches" },
          tags: [],
          keywords: ["branchwide-sentinel"],
          links: [],
          sections: {
            facts: {
              text: "Branchwide sentinel shared by every chat in the group.",
              updatedAt: "2026-07-17T00:00:00.000Z",
            },
          },
        });
        const chatOnlySearch = await app.inject({
          method: "POST",
          url: "/api/long-term-memory/search",
          headers,
          payload: { queryText: "branchwide-sentinel", scope: { chatId: "chat-a" } },
        });
        assert.equal(chatOnlySearch.statusCode, 200, chatOnlySearch.body);
        const chatOnlyTurn = await prepareGenerationLongTermMemory({
          root: storageService.storage.root,
          chatId: "chat-a",
          chatMode: "roleplay",
          characterIds: ["character-mara"],
          messages: [{ role: "user", content: "branchwide-sentinel" }],
          debugMode: true,
        });
        assert.deepEqual(
          chatOnlySearch.json().chunks.map((candidate: any) => candidate.chunk.noteId),
          [groupScopeSentinel],
          "a chat-only search scope must include the chat's group memories",
        );
        assert.deepEqual(
          chatOnlySearch.json().chunks.map((candidate: any) => candidate.chunk.noteId),
          chatOnlyTurn?.receipt.artifact.chunks.map((candidate: any) => candidate.chunk.noteId),
          "a chat-only search scope must select what the chat's turn injects",
        );

        const explicitOverrides = await app.inject({
          method: "POST",
          url: "/api/long-term-memory/search",
          headers,
          payload: {
            queryText: recallQuery,
            scope: recallScope,
            maxChunks: 2,
            maxTokens: 256,
            minScore: 0,
            includeResolved: false,
            semanticWeight: 0.25,
          },
        });
        assert.equal(explicitOverrides.statusCode, 200, explicitOverrides.body);
        assert.deepEqual(explicitOverrides.json().recallSettings, {
          mode: "roleplay",
          recallStyle: "custom",
          maxChunks: 2,
          maxTokens: 256,
          scoreThreshold: 0,
          includeResolved: false,
          weights: { semanticWeight: 0.25, lexicalWeight: 0.6, graphWeight: 0, keywordWeight: 0.4 },
        });
        // A legacy chat memory count no longer cuts by count: it caps that chat's token budget.
        chats[0].metadata = { ...chats[0].metadata, longTermMemoryMaxChunks: 1 };
        const legacyCount = await app.inject({
          method: "POST",
          url: "/api/long-term-memory/search",
          headers,
          payload: { queryText: recallQuery, scope: recallScope },
        });
        assert.equal(legacyCount.statusCode, 200, legacyCount.body);
        assert.equal(legacyCount.json().recallSettings.maxTokens, 256);
        assert.equal("maxChunks" in legacyCount.json().recallSettings, false);
        assert.equal(legacyCount.json().promptBudgetTokens, 256);
      } finally {
        chats[0].metadata = previousChatMetadata;
        chats[0].characterIds = previousChatCharacterIds;
        await storageService.storage.deleteNotesPermanently([characterScopeSentinel, groupScopeSentinel]);
      }
      const transferPreview = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/transfer-preview",
        headers,
        payload: {
          noteIds: ["world_route_fixture"],
          mode: "copy",
          destinationChatId: "chat-b",
        },
      });
      assert.equal(transferPreview.statusCode, 200, transferPreview.body);
      assert.deepEqual(transferPreview.json().buckets.ready, ["world_route_fixture"]);
      await storageService.storage.createNote({
        id: "world_transfer_destination_conflict",
        title: "Destination conflict",
        type: "world",
        status: "active",
        modes: ["roleplay"],
        scope: { chatId: "chat-b", chatIds: ["chat-b"] },
        tags: [],
        keywords: [],
        links: [],
        sections: {
          facts: {
            text: "The cobalt key is beneath the observatory.",
            updatedAt: "2026-07-17T00:00:00.000Z",
          },
        },
      });
      const staleTransfer = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/transfer",
        headers,
        payload: {
          requestedNoteIds: ["world_route_fixture"],
          derivedNoteIds: [],
          applyNoteIds: ["world_route_fixture"],
          mode: "copy",
          destinationChatId: "chat-b",
        },
      });
      assert.equal(staleTransfer.statusCode, 409, staleTransfer.body);
      assert.match(staleTransfer.json().error, /Refresh the preview/);
      assert.deepEqual((await storageService.storage.getNote("world_route_fixture")).scope, {
        chatId: "chat-a",
        chatIds: ["chat-a"],
      });
      await storageService.storage.deleteNotesPermanently(["world_transfer_destination_conflict"]);
      const transfer = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/transfer",
        headers,
        payload: {
          requestedNoteIds: ["world_route_fixture"],
          derivedNoteIds: [],
          applyNoteIds: ["world_route_fixture"],
          mode: "copy",
          destinationChatId: "chat-b",
        },
      });
      assert.equal(transfer.statusCode, 200, transfer.body);
      assert.deepEqual(transfer.json().updatedNoteIds, ["world_route_fixture"]);
      assert.deepEqual(Object.keys(transfer.json().rebuild).sort(), [
        "chunkCount",
        "embeddedChunkCount",
        "embeddingsAvailable",
        "generatedAt",
        "noteCount",
      ]);
      assert.equal("manifest" in transfer.json().rebuild, false);
      assert.equal("sourceChunkCount" in transfer.json().rebuild, false);
      await storageService.storage.createNote({
        id: "world_persona_transfer",
        title: "Persona transfer fixture",
        type: "world",
        status: "active",
        modes: ["roleplay"],
        scope: {
          chatId: "chat-persona-a",
          chatIds: ["chat-persona-a"],
          personaId: "persona-a",
        },
        tags: [],
        keywords: [],
        links: [],
        sections: {
          facts: {
            text: "This memory belongs to persona A.",
            updatedAt: "2026-07-17T00:00:00.000Z",
          },
        },
      });
      const personaTransfer = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/transfer",
        headers,
        payload: {
          requestedNoteIds: ["world_persona_transfer"],
          derivedNoteIds: [],
          applyNoteIds: ["world_persona_transfer"],
          mode: "copy",
          destinationChatId: "chat-persona-b",
        },
      });
      assert.equal(personaTransfer.statusCode, 200, personaTransfer.body);
      assert.deepEqual((await storageService.storage.getNote("world_persona_transfer")).scope, {
        chatId: "chat-persona-a",
        chatIds: ["chat-persona-a", "chat-persona-b"],
        personaId: "persona-a",
        personaIds: ["persona-a"],
      });
      const extractSource = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes",
        headers,
        payload: {
          id: "source_route_extract",
          title: "Observatory report",
          type: "source",
          status: "active",
          modes: ["roleplay"],
          scope: { chatId: "chat-a", chatIds: ["chat-a"] },
          tags: ["source_summary"],
          keywords: [],
          links: [],
          sections: {
            source: {
              text: "Mara seals the observatory gate at dusk.",
              updatedAt: "2026-07-17T00:00:00.000Z",
            },
          },
        },
      });
      assert.equal(extractSource.statusCode, 400, extractSource.body);
      await storageService.storage.createNote({
        id: "source_route_extract",
        title: "Observatory report",
        type: "source",
        status: "active",
        modes: ["roleplay"],
        scope: {
          chatId: "chat-persona-a",
          chatIds: ["chat-persona-a"],
          personaId: "persona-a",
        },
        tags: ["source_summary", "imported_chat"],
        keywords: [],
        links: [],
        provenance: {
          kind: "chat_summary",
          sourceId: "chat-a",
          entryId: "route-extract",
        },
        sections: {
          source: {
            text: "Mara seals the observatory gate at dusk.",
            updatedAt: "2026-07-17T00:00:00.000Z",
          },
        },
      });
      const sourceMetadataUpdate = await app.inject({
        method: "PATCH",
        url: "/api/long-term-memory/notes/source_route_extract",
        headers,
        payload: { title: "Updated observatory report" },
      });
      assert.equal(sourceMetadataUpdate.statusCode, 200, sourceMetadataUpdate.body);
      assert.equal(sourceMetadataUpdate.json().note.title, "Updated observatory report");
      const sourceContentUpdate = await app.inject({
        method: "PATCH",
        url: "/api/long-term-memory/notes/source_route_extract",
        headers,
        payload: {
          sections: {
            source: {
              text: "Replaced source text.",
              updatedAt: "2026-07-17T01:00:00.000Z",
            },
          },
        },
      });
      assert.equal(sourceContentUpdate.statusCode, 400, sourceContentUpdate.body);
      assert.equal(
        (await storageService.storage.getNote("source_route_extract")).sections.source.text,
        "Mara seals the observatory gate at dusk.",
      );
      const inferredChatExtraction = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/source_route_extract/extract",
        headers,
        payload: {},
      });
      assert.equal(inferredChatExtraction.statusCode, 200, inferredChatExtraction.body);
      assert.equal(modelRequests.at(-1)?.chatConnectionId, "connection-a");
      assert.deepEqual((await storageService.storage.getNote("source_route_extract")).modes, ["roleplay"]);
      const modesExtraction = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/source_route_extract/extract",
        headers,
        payload: { modes: ["conversation", "roleplay"] },
      });
      assert.equal(modesExtraction.statusCode, 200, modesExtraction.body);
      assert.deepEqual((await storageService.storage.getNote("source_route_extract")).modes, [
        "conversation",
        "roleplay",
      ]);
      const withoutPreviousMode = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/source_route_extract/extract",
        headers,
        payload: { modes: ["conversation"] },
      });
      assert.equal(withoutPreviousMode.statusCode, 200, withoutPreviousMode.body);
      const conversationOnly = await storageService.storage.getNote("source_route_extract");
      assert.deepEqual(conversationOnly.modes, ["conversation"]);
      assert.equal(conversationOnly.extractionFingerprint?.extractionMode, "roleplay");
      const disabledExplicitMode = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/source_route_extract/extract",
        headers,
        payload: { modes: ["roleplay"], mode: "conversation" },
      });
      assert.equal(disabledExplicitMode.statusCode, 400, disabledExplicitMode.body);
      assert.match(disabledExplicitMode.json().error, /mode is not enabled/);
      const missingChatModes = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/source_route_extract/extract",
        headers,
        payload: { chatId: "chat-missing-1227", modes: ["roleplay"] },
      });
      assert.equal(missingChatModes.statusCode, 404, missingChatModes.body);
      const rejected = await storageService.storage.getNote("source_route_extract");
      assert.deepEqual(rejected.modes, ["conversation"]);
      assert.equal(rejected.version, conversationOnly.version);
      const restoreModes = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/source_route_extract/extract",
        headers,
        payload: { modes: ["roleplay"] },
      });
      assert.equal(restoreModes.statusCode, 200, restoreModes.body);
      assert.deepEqual((await storageService.storage.getNote("source_route_extract")).modes, ["roleplay"]);
      await storageService.storage.createNote({
        id: "source_route_extract_unknown_chat",
        title: "Unknown source chat fixture",
        type: "source",
        status: "active",
        modes: ["roleplay"],
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        tags: ["source_summary"],
        keywords: [],
        links: [],
        provenance: {
          kind: "chat_summary",
          sourceId: "missing-chat",
          entryId: "route-extract-unknown",
        },
        sections: {
          source: {
            text: "This source keeps its existing scope.",
            updatedAt: "2026-07-17T00:00:00.000Z",
          },
        },
      });
      const unknownInferredChatExtraction = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/source_route_extract_unknown_chat/extract",
        headers,
        payload: {},
      });
      assert.equal(unknownInferredChatExtraction.statusCode, 200, unknownInferredChatExtraction.body);
      assert.equal(modelRequests.at(-1)?.chatConnectionId, null);
      await storageService.storage.createNote({
        id: "source_delete_keep",
        title: "Keep source fixture",
        type: "source",
        status: "active",
        modes: ["roleplay"],
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        tags: ["source_summary"],
        keywords: [],
        links: [],
        provenance: {
          kind: "chat_summary",
          sourceId: "chat-a",
          entryId: "delete-keep",
        },
        sections: {
          source: {
            text: "Keep this extracted memory.",
            updatedAt: "2026-07-17T00:00:00.000Z",
          },
        },
      });
      await storageService.storage.createNote({
        id: "world_delete_keep",
        title: "Kept extracted memory",
        type: "world",
        status: "active",
        modes: ["roleplay"],
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        tags: [],
        keywords: [],
        links: [{ relation: "extracted_from", target: "source_delete_keep" }],
        sections: {
          facts: {
            text: "This memory remains.",
            updatedAt: "2026-07-17T00:00:00.000Z",
          },
        },
      });
      const keepSource = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/permanent-delete",
        headers,
        payload: { ids: ["source_delete_keep"], retractExtracted: false },
      });
      assert.equal(keepSource.statusCode, 400, keepSource.body);
      assert.equal(keepSource.json().code, "ltm_source_lineage_preview_required");
      assert.ok(await storageService.storage.getNote("source_delete_keep"));
      assert.ok(await storageService.storage.getNote("world_delete_keep"));
      await storageService.storage.createNote({
        id: "source_delete_stale",
        title: "Stale source fixture",
        type: "source",
        status: "active",
        modes: ["roleplay"],
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        tags: ["source_summary"],
        keywords: [],
        links: [],
        provenance: { kind: "chat_summary", sourceId: "chat-a", entryId: "stale" },
        sections: { source: { text: "Stale source.", updatedAt: "2026-07-17T00:00:00.000Z" } },
      });
      await storageService.storage.createNote({
        ...routeNoteFixture,
        id: "world_delete_stale_a",
        links: [{ relation: "extracted_from", target: "source_delete_stale" }],
      });
      await storageService.storage.createNote({
        ...routeNoteFixture,
        id: "world_delete_stale_b",
        links: [{ relation: "extracted_from", target: "source_delete_stale" }],
      });
      const staleDelete = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/permanent-delete",
        headers,
        payload: {
          ids: ["source_delete_stale", "world_delete_stale_a"],
          retractExtracted: true,
          excludedNoteIds: [],
          lineageSourceNoteId: "source_delete_stale",
          expectedLineageNoteIds: ["source_delete_stale", "world_delete_stale_a"],
        },
      });
      assert.equal(staleDelete.statusCode, 409, staleDelete.body);
      assert.ok(await storageService.storage.getNote("world_delete_stale_b"));
      await storageService.storage.createNote({
        id: "source_delete_retract",
        title: "Retract source fixture",
        type: "source",
        status: "active",
        modes: ["roleplay"],
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        tags: ["source_summary"],
        keywords: [],
        links: [],
        provenance: {
          kind: "chat_summary",
          sourceId: "chat-a",
          entryId: "delete-retract",
        },
        sections: {
          source: {
            text: "Retract this extracted memory.",
            updatedAt: "2026-07-17T00:00:00.000Z",
          },
        },
      });
      await storageService.storage.createNote({
        id: "world_delete_retract",
        title: "Retracted extracted memory",
        type: "world",
        status: "active",
        modes: ["roleplay"],
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        tags: [],
        keywords: [],
        links: [{ relation: "extracted_from", target: "source_delete_retract" }],
        sections: {
          facts: {
            text: "This memory is retracted.",
            updatedAt: "2026-07-17T00:00:00.000Z",
            contributions: [
              {
                owner: "source",
                sourceNoteId: "source_delete_retract",
                sourceHash: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
                text: "This memory is retracted.",
                updatedAt: "2026-07-17T00:00:00.000Z",
                evidence: ["source_note:source_delete_retract"],
              },
            ],
          },
        },
      });
      await storageService.storage.projectNote("world_delete_retract", "world", (current: any) => ({
        ...current,
        sections: {
          facts: {
            ...current.sections.facts,
            contributions: [
              {
                owner: "source",
                sourceNoteId: "source_delete_retract",
                sourceHash: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
                text: "This memory is retracted.",
                updatedAt: "2026-07-17T00:00:00.000Z",
                evidence: ["source_note:source_delete_retract"],
              },
            ],
          },
        },
      }));
      const oversizedLineage = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/permanent-delete",
        headers,
        payload: {
          ids: ["source_delete_retract"],
          retractExtracted: true,
          excludedNoteIds: ["world_delete_retract"],
          lineageSourceNoteId: "source_delete_retract",
          expectedLineageNoteIds: [
            "source_delete_retract",
            "world_delete_retract",
            ...Array.from({ length: 998 }, (_, index) => `world_lineage_${index}`),
          ],
        },
      });
      assert.equal(
        oversizedLineage.statusCode,
        409,
        "a 1,000-ID lineage must pass request validation before stale-lineage detection",
      );
      const { getPackageFiles } =
        await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/package-runtime.ts");
      const packageFiles = getPackageFiles();
      const readFileBytes = packageFiles.read;
      packageFiles.read = async (path) => {
        if (path.endsWith(".jsonl") && path.includes("debug")) throw new Error("unreadable log");
        return readFileBytes(path);
      };
      const retractSource = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/permanent-delete",
        headers,
        payload: {
          ids: ["source_delete_retract"],
          retractExtracted: true,
          excludedNoteIds: ["world_delete_retract"],
          lineageSourceNoteId: "source_delete_retract",
          expectedLineageNoteIds: ["source_delete_retract", "world_delete_retract"],
        },
      });
      packageFiles.read = readFileBytes;
      assert.equal(retractSource.statusCode, 200, retractSource.body);
      assert.equal(retractSource.json().activityLogCleaned, false, "the caller hears that the log kept the text");
      const holdsDeletedText = async () =>
        (await app.inject({ method: "GET", url: "/api/long-term-memory/debug-log?limit=1", headers })).json()
          .holdsDeletedText;
      assert.equal(await holdsDeletedText(), true, "Activity says so for as long as the text can be there");
      assert.deepEqual(retractSource.json().detachedNoteIds, ["world_delete_retract"]);
      assert.equal(await storageService.storage.getNote("source_delete_retract"), null);
      assert.deepEqual((await storageService.storage.getNote("world_delete_retract"))?.sections.facts.contributions, [
        {
          owner: "manual",
          text: "This memory is retracted.",
          updatedAt: "2026-07-17T00:00:00.000Z",
        },
      ]);
      const derivedResponse = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/notes/source_delete_retract/derived",
        headers,
      });
      assert.equal(derivedResponse.statusCode, 404);
      const invalidMode = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/source_route_extract/extract",
        headers,
        payload: { chatId: "chat-a", mode: "conversation" },
      });
      assert.equal(invalidMode.statusCode, 400, invalidMode.body);
      assert.match(invalidMode.json().error, /mode is not enabled/);
      const missingModel = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/source_route_extract/extract",
        headers,
        payload: { chatId: "chat-a", model: "missing-model" },
      });
      assert.equal(missingModel.statusCode, 400, missingModel.body);
      assert.equal(missingModel.json().code, "ltm_model_configuration");
      assert.equal(missingModel.json().error, "Language model connection not found: connection-a");
      const brokenModel = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/source_route_extract/extract",
        headers,
        payload: { chatId: "chat-a", model: "corrupt-key-extract" },
      });
      assert.equal(brokenModel.statusCode, 500, brokenModel.body);
      assert.deepEqual(brokenModel.json(), {
        error: "Failed to extract long-term memory from source note",
        code: "ltm_unexpected_failure",
      });
      const extracted = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/source_route_extract/extract",
        headers,
        payload: {
          chatId: "chat-a",
          connectionId: "request-connection",
          model: "request-model",
        },
      });
      assert.equal(extracted.statusCode, 200, extracted.body);
      assert.deepEqual(
        extracted
          .json()
          .draft?.mutations.map((mutation: any) => mutation.note?.id)
          .sort(),
        ["char_mara", "timeline_observatory_gate_sealed_1bbd9d3c48", "world_observatory_gate"],
      );
      assert.deepEqual(
        extracted.json().draft?.mutations.find((mutation: any) => mutation.note?.id === "char_mara")?.note.subjects,
        [
          {
            key: "character:character-mara",
            ref: { kind: "character", id: "character-mara" },
          },
        ],
      );
      assert.deepEqual(modelRequests.at(-1), {
        connectionId: "request-connection",
        chatConnectionId: "connection-a",
        model: "request-model",
      });
      assert.equal(completionOptions.at(-1)?.debugMode, true);
      assert.equal(completionOptions.at(-1)?.maxTokens, 4_000);
      assert.equal(completionOptions.at(-1)?.temperature, 0);
      assert.equal(completionOptions.at(-1)?.reasoningEffort, "low");
      assert.equal(completionOptions.at(-1)?.verbosity, "low");
      assert.equal(completionOptions.at(-1)?.responseFormat?.type, "json_schema");
      assert.equal("model" in completionOptions.at(-1), false);
      assert.equal("stream" in completionOptions.at(-1), false);
      assert.equal(
        completionMessages
          .at(-1)
          .some((message: any) => message.content.includes("Mara seals the observatory gate at dusk.")),
        true,
      );
      assert.deepEqual(
        completionOptions.at(-1)?.responseFormat?.json_schema?.schema?.properties?.units?.items?.properties?.claimKind
          ?.enum,
        ["static", "change"],
      );
      assert.equal(
        completionOptions
          .at(-1)
          ?.responseFormat?.json_schema?.schema?.properties?.units?.items?.required?.includes("claimKind"),
        true,
      );
      const grammarErrors = [
        "Failed to initialize samplers: failed to parse grammar",
        "Failed to parse grammar",
        "Error parsing grammar",
      ];
      for (const errorMessage of grammarErrors) {
        grammarErrorMessage = errorMessage;
        failGrammarOnce = true;
        const grammarFallback = await app.inject({
          method: "POST",
          url: "/api/long-term-memory/notes/source_route_extract/extract",
          headers,
          payload: { chatId: "chat-a" },
        });
        assert.equal(grammarFallback.statusCode, 200, grammarFallback.body);
        assert.deepEqual(
          grammarFallback
            .json()
            .draft?.mutations.map((mutation: any) => mutation.note?.id)
            .sort(),
          ["char_mara", "timeline_observatory_gate_sealed_1bbd9d3c48", "world_observatory_gate"],
        );
        assert.equal(completionOptions.at(-2)?.responseFormat?.type, "json_schema");
        assert.equal("responseFormat" in completionOptions.at(-1), false);
      }
      fitContextMode = "reduced";
      const reducedBudget = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/source_route_extract/extract",
        headers,
        payload: { chatId: "chat-a" },
      });
      assert.equal(reducedBudget.statusCode, 200, reducedBudget.body);
      assert.equal(completionOptions.at(-1)?.maxTokens, 256);
      fitContextMode = "trimmed";
      const trimmedContext = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/source_route_extract/extract",
        headers,
        payload: { chatId: "chat-a" },
      });
      assert.equal(trimmedContext.statusCode, 400, trimmedContext.body);
      assert.equal(trimmedContext.json().code, "ltm_model_context_capacity");
      assert.match(trimmedContext.json().error, /source is too large/);
      fitContextMode = "normal";
      assert.equal(
        debugOverrides.some((entry) => entry.enabled && entry.message.includes("extraction prompt")),
        true,
      );
      await storageService.storage.createNote({
        id: "world_cross_scope_derived",
        title: "Cross-scope derived memory",
        type: "world",
        status: "active",
        modes: ["roleplay"],
        scope: { chatId: "chat-b", chatIds: ["chat-b"] },
        tags: [],
        keywords: [],
        links: [{ target: "source_route_extract", relation: "extracted_from" }],
        sections: {
          facts: {
            text: "A memory derived in another chat.",
            updatedAt: "2026-07-17T00:00:00.000Z",
          },
        },
      });
      const crossScopeDerived = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/notes/source_route_extract/derived",
        headers,
      });
      assert.equal(crossScopeDerived.statusCode, 200, crossScopeDerived.body);
      assert.equal(
        crossScopeDerived
          .json()
          .memories.some(
            (note: any) =>
              note.id === "world_cross_scope_derived" &&
              note.scope.chatId === "chat-b" &&
              note.sections === undefined &&
              note.previewText === "A memory derived in another chat." &&
              typeof note.incomingLinkCount === "number" &&
              typeof note.outgoingLinkCount === "number",
          ),
        true,
      );
      assert.equal(typeof crossScopeDerived.json().sourceIncomingLinkCount, "number");
      await storageService.storage.createNote({
        id: "source_transfer_second_parent",
        title: "Second transfer parent",
        type: "source",
        status: "active",
        modes: ["roleplay"],
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        tags: ["source_summary"],
        keywords: [],
        links: [],
        provenance: { kind: "chat_summary", sourceId: "chat-a", entryId: "second-parent" },
        sections: { source: { text: "Second parent.", updatedAt: "2026-07-17T00:00:00.000Z" } },
      });
      await storageService.storage.createNote({
        ...routeNoteFixture,
        id: "world_transfer_multi_source",
        links: [
          { target: "source_route_extract", relation: "extracted_from" },
          { target: "source_transfer_second_parent", relation: "extracted_from" },
        ],
      });
      await storageService.storage.createNote({
        ...routeNoteFixture,
        id: "world_transfer_multi_descendant",
        links: [{ target: "world_transfer_multi_source", relation: "extracted_from" }],
      });
      const transferWithDerived = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/transfer-preview",
        headers,
        payload: {
          noteIds: ["source_route_extract"],
          mode: "copy",
          destinationChatId: "chat-b",
          includeDerived: true,
        },
      });
      assert.equal(transferWithDerived.statusCode, 200, transferWithDerived.body);
      assert.equal(transferWithDerived.json().selection.derivedNoteIds.includes("world_cross_scope_derived"), true);
      assert.equal(
        transferWithDerived.json().selection.derivedNoteIds.includes("world_transfer_multi_descendant"),
        true,
        "transfer must retain descendants through every extracted_from parent",
      );
      assert.deepEqual(
        transferWithDerived.json().items.find((item: any) => item.noteId === "world_transfer_multi_source")
          ?.sourceNoteIds,
        ["source_route_extract", "source_transfer_second_parent"],
      );
      const transferWithoutDerived = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/transfer-preview",
        headers,
        payload: {
          noteIds: ["source_route_extract"],
          mode: "copy",
          destinationChatId: "chat-b",
          includeDerived: false,
        },
      });
      assert.equal(transferWithoutDerived.statusCode, 200, transferWithoutDerived.body);
      assert.equal(transferWithoutDerived.json().selection.includedDerivedCount, 0);
      const transferWithSelectedDerived = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/transfer-preview",
        headers,
        payload: {
          noteIds: ["source_route_extract"],
          derivedNoteIds: ["world_cross_scope_derived"],
          mode: "copy",
          destinationChatId: "chat-b",
        },
      });
      assert.equal(transferWithSelectedDerived.statusCode, 200, transferWithSelectedDerived.body);
      assert.deepEqual(transferWithSelectedDerived.json().selection.derivedNoteIds, ["world_cross_scope_derived"]);
      await storageService.storage.createNote({
        id: "source_transfer_noop_root",
        title: "No-op transfer root",
        type: "source",
        status: "active",
        modes: ["roleplay"],
        scope: { chatId: "chat-b", chatIds: ["chat-b"] },
        tags: ["source_summary"],
        keywords: [],
        links: [],
        provenance: {
          kind: "lorebook",
          sourceId: "transfer-fixture",
          entryId: "root",
        },
        sections: {
          source: {
            text: "Transfer root",
            updatedAt: "2026-07-17T00:00:00.000Z",
          },
        },
      });
      await storageService.storage.createNote({
        id: "world_transfer_ready_derived",
        title: "Ready derived transfer",
        type: "world",
        status: "active",
        modes: ["roleplay"],
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        tags: [],
        keywords: [],
        links: [{ target: "source_transfer_noop_root", relation: "extracted_from" }],
        sections: {
          facts: {
            text: "Ready derived transfer",
            updatedAt: "2026-07-17T00:00:00.000Z",
          },
        },
      });
      const derivedOnlyPreview = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/transfer-preview",
        headers,
        payload: {
          noteIds: ["source_transfer_noop_root"],
          mode: "copy",
          destinationChatId: "chat-b",
          includeDerived: true,
        },
      });
      assert.equal(derivedOnlyPreview.statusCode, 200, derivedOnlyPreview.body);
      assert.deepEqual(derivedOnlyPreview.json().buckets.noOp, ["source_transfer_noop_root"]);
      assert.deepEqual(derivedOnlyPreview.json().buckets.ready, ["world_transfer_ready_derived"]);
      const derivedOnlyApply = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/transfer",
        headers,
        payload: {
          requestedNoteIds: ["source_transfer_noop_root"],
          derivedNoteIds: ["world_transfer_ready_derived"],
          applyNoteIds: ["world_transfer_ready_derived"],
          mode: "copy",
          destinationChatId: "chat-b",
        },
      });
      assert.equal(derivedOnlyApply.statusCode, 200, derivedOnlyApply.body);
      assert.deepEqual(derivedOnlyApply.json().updatedNoteIds, ["world_transfer_ready_derived"]);
      const extractionActivity = (
        await app.inject({
          method: "GET",
          url: "/api/long-term-memory/debug-log?sourceNoteId=source_route_extract",
          headers,
        })
      ).json().events as any[];
      const extractionOperationId = extracted.json().operationId;
      assert.equal(
        extractionActivity.some(
          (event) =>
            event.operationId === extractionOperationId &&
            event.action === "extract_source_note" &&
            event.status === "ok",
        ),
        true,
      );
      const requestActivity = extractionActivity.find(
        (event) =>
          event.operationId === extractionOperationId &&
          event.action === "evidence_unit_request" &&
          event.status === "started",
      );
      assert.equal(requestActivity?.model, "request-model");
      assert.equal(requestActivity?.counts?.sourceChars, 40);
      assert.equal(requestActivity?.details?.reasoningEffort, "low");
      for (const [filter, field, expected] of [
        ["phase=extraction", "phase", "extraction"],
        ["status=error", "status", "error"],
      ] as const) {
        const activity = await app.inject({
          method: "GET",
          url: `/api/long-term-memory/debug-log?${filter}`,
          headers,
        });
        assert.equal(activity.statusCode, 200, activity.body);
        assert.equal(activity.json().events.length > 0, true);
        assert.equal(
          activity.json().events.every((event: any) => event[field] === expected),
          true,
        );
      }
      for (const query of ["phase=invalid", "status=invalid"]) {
        const invalidDebugFilter = await app.inject({
          method: "GET",
          url: `/api/long-term-memory/debug-log?${query}`,
          headers,
        });
        assert.equal(invalidDebugFilter.statusCode, 400, invalidDebugFilter.body);
      }
      const chatDrafts = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/drafts?chatId=chat-a",
        headers,
      });
      assert.equal(chatDrafts.statusCode, 200, chatDrafts.body);
      assert.equal(
        chatDrafts.json().some((draft: any) => draft.id === extracted.json().draft.id),
        true,
      );
      const pendingCount = (
        await app.inject({
          method: "GET",
          url: "/api/long-term-memory/drafts/pending-count?chatId=chat-a",
          headers,
        })
      ).json();
      assert.equal(pendingCount.count, 1);
      // The Review tab counts the memories waiting in the suggestions, not the suggestions.
      assert.equal(pendingCount.mutations, extracted.json().draft.mutations.length);
      assert.equal(pendingCount.mutations > 0, true);
      // Sources checks the pending drafts alone, without sources that only have dropped memories.
      assert.equal(pendingCount.drafts, 1);
      assert.equal(modelCalls > 1, true);
      const autoApplied = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/source_route_extract/extract",
        headers,
        payload: { chatId: "chat-a", applyLowRisk: true },
      });
      assert.equal(autoApplied.statusCode, 200, autoApplied.body);
      assert.equal(autoApplied.json().appliedMutationIds.length > 0, true);
      assert.equal(autoApplied.json().draft.indexRebuildStatus, "not_requested");
      assert.equal(modelCalls > 2, true);
      for (const [id, createdAt, text] of [
        ["char_mara_legacy_a", "2026-07-15T00:00:00.000Z", "Mara guards the eastern gate."],
        ["char_mara_legacy_b", "2026-07-16T00:00:00.000Z", "Mara seals the western gate."],
      ] as const) {
        await storageService.storage.createNote({
          id,
          title: "Mara",
          type: "character",
          status: "active",
          modes: ["roleplay"],
          scope: { chatId: "chat-a", chatIds: ["chat-a"] },
          tags: [],
          keywords: [],
          createdAt,
          updatedAt: createdAt,
          links: [],
          sections: { facts: { text, updatedAt: createdAt } },
        });
      }
      await storageService.storage.updateNote("world_route_fixture", {
        links: [{ target: "char_mara_legacy_b", relation: "affects_character" }],
      });
      const identityPreview = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/identity-repair/preview",
        headers,
        payload: { scope: { chatId: "chat-a", chatIds: ["chat-a"] } },
      });
      assert.equal(identityPreview.statusCode, 200, identityPreview.body);
      const identityCandidate = identityPreview
        .json()
        .candidates.find((candidate: any) => candidate.duplicateNoteIds.includes("char_mara_legacy_b"));
      assert.equal(identityCandidate.canonicalNoteId, "char_mara_legacy_a");
      const noOpIdentityApply = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/identity-repair/apply",
        headers,
        payload: {
          scope: { chatId: "chat-a", chatIds: ["chat-a"] },
          repairs: [
            {
              candidateId: identityCandidate.id,
              canonicalNoteId: identityCandidate.canonicalNoteId,
              excludedNoteIds: identityCandidate.duplicateNoteIds,
              sectionChoices: [],
            },
          ],
        },
      });
      assert.equal(noOpIdentityApply.statusCode, 400, noOpIdentityApply.body);
      assert.equal(noOpIdentityApply.json().code, "identity_repair_noop");
      const swappedIdentityPreview = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/identity-repair/preview",
        headers,
        payload: {
          scope: { chatId: "chat-a", chatIds: ["chat-a"] },
          canonicalNoteIds: {
            [identityCandidate.id]: "char_mara_legacy_b",
          },
        },
      });
      assert.equal(swappedIdentityPreview.statusCode, 200, swappedIdentityPreview.body);
      const swappedIdentityCandidate = swappedIdentityPreview
        .json()
        .candidates.find((candidate: any) => candidate.id === identityCandidate.id);
      assert.equal(swappedIdentityCandidate.canonicalNoteId, "char_mara_legacy_b");
      assert.equal(
        swappedIdentityCandidate.additiveContent.some((content: any) =>
          content.addedLines.some((line: string) => line.includes("eastern gate")),
        ),
        true,
      );
      const staleCanonicalPreview = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/identity-repair/preview",
        headers,
        payload: {
          scope: { chatId: "chat-a", chatIds: ["chat-a"] },
          canonicalNoteIds: {
            [identityCandidate.id]: "char_missing_canonical",
          },
        },
      });
      assert.equal(staleCanonicalPreview.statusCode, 409, staleCanonicalPreview.body);
      assert.equal(staleCanonicalPreview.json().code, "identity_repair_stale");
      const identityApply = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/identity-repair/apply",
        headers,
        payload: {
          scope: { chatId: "chat-a", chatIds: ["chat-a"] },
          repairs: [
            {
              candidateId: identityCandidate.id,
              canonicalNoteId: swappedIdentityCandidate.canonicalNoteId,
              excludedNoteIds: ["char_mara"],
              sectionChoices: [],
            },
          ],
        },
      });
      assert.equal(identityApply.statusCode, 200, identityApply.body);
      assert.deepEqual(Object.keys(identityApply.json().rebuild).sort(), [
        "chunkCount",
        "embeddedChunkCount",
        "embeddingsAvailable",
        "generatedAt",
        "noteCount",
      ]);
      assert.equal("manifest" in identityApply.json().rebuild, false);
      assert.equal("sourceChunkCount" in identityApply.json().rebuild, false);
      assert.deepEqual(identityApply.json().repairs[0].archivedNoteIds, ["char_mara_legacy_a"]);
      assert.deepEqual((await storageService.storage.getNote("char_mara_legacy_b")).subjects, [
        {
          key: "character:character-mara",
          ref: { kind: "character", id: "character-mara" },
        },
      ]);
      assert.match((await storageService.storage.getNote("char_mara_legacy_b")).sections.facts.text, /eastern gate/);
      assert.equal((await storageService.storage.getNote("char_mara_legacy_a")).status, "archived");
      assert.equal((await storageService.storage.getNote("world_route_fixture")).links[0].target, "char_mara_legacy_b");
      assert.equal(identityApply.json().integrity.ok, true);
      for (const [id, createdAt, text] of [
        ["char_nyra_persona_a", "2026-07-17T00:00:00.000Z", "Nyra charts the northern passage."],
        ["char_nyra_persona_b", "2026-07-18T00:00:00.000Z", "Nyra marks the southern passage."],
      ] as const) {
        await storageService.storage.createNote({
          id,
          title: "Nyra",
          type: "character",
          status: "active",
          modes: ["roleplay"],
          scope: { personaId: "persona-fixture" },
          tags: [],
          keywords: [],
          createdAt,
          updatedAt: createdAt,
          links: [],
          sections: { facts: { text, updatedAt: createdAt } },
        });
      }
      const personaIdentityPreview = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/identity-repair/preview",
        headers,
        payload: { scope: { personaId: "persona-fixture" } },
      });
      assert.equal(personaIdentityPreview.statusCode, 200, personaIdentityPreview.body);
      const personaIdentityCandidate = personaIdentityPreview
        .json()
        .candidates.find((candidate: any) => candidate.duplicateNoteIds.includes("char_nyra_persona_b"));
      assert.ok(personaIdentityCandidate);
      const personaIdentityRepair = {
        scope: { personaId: "persona-fixture" },
        repairs: [
          {
            candidateId: personaIdentityCandidate.id,
            canonicalNoteId: personaIdentityCandidate.canonicalNoteId,
            excludedNoteIds: [],
            sectionChoices: [],
          },
        ],
      };
      const identityBackupsRoot = join(
        dirname(storageService.storage.root),
        "backups",
        "long-term-memory-identity-repairs",
      );
      // A repair that fails and cannot restore its backup says so without the underlying message, which is logged.
      const earlierIdentityBackups = new Set(await readdir(identityBackupsRoot));
      const originalUpdateNote = storagePrototype.updateNote;
      const repairWriteError = new Error("EIO: write '/private/marinara/char_nyra_persona_a.json'");
      storagePrototype.updateNote = async () => {
        for (const name of await readdir(identityBackupsRoot))
          if (!earlierIdentityBackups.has(name)) await rm(join(identityBackupsRoot, name), { recursive: true });
        throw repairWriteError;
      };
      let unrestoredIdentityApply: any;
      try {
        unrestoredIdentityApply = await app.inject({
          method: "POST",
          url: "/api/long-term-memory/identity-repair/apply",
          headers,
          payload: personaIdentityRepair,
        });
      } finally {
        storagePrototype.updateNote = originalUpdateNote;
      }
      assert.equal(unrestoredIdentityApply.statusCode, 500, unrestoredIdentityApply.body);
      assert.deepEqual(unrestoredIdentityApply.json(), {
        error: "Identity repair failed and its backup could not be restored. Details are in the server log.",
        code: "identity_repair_restore_failed",
      });
      assert.equal(loggedErrors.includes(repairWriteError), true);
      // Issue #1328: a repair backup only serves its own rollback, so a successful identity repair
      // keeps the newest three and always keeps its own.
      const staleBackupNames = ["stale-1", "stale-2", "stale-3", "stale-4"];
      for (const [position, name] of staleBackupNames.entries()) {
        // The package's folder keeps no empty folders, so each backup holds its manifest.
        await mkdir(join(identityBackupsRoot, name), { recursive: true });
        await writeFile(join(identityBackupsRoot, name, "manifest.json"), "{}");
        const stamp = new Date(Date.UTC(2001, 0, position + 1));
        await utimes(join(identityBackupsRoot, name), stamp, stamp);
      }
      const personaIdentityApply = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/identity-repair/apply",
        headers,
        payload: personaIdentityRepair,
      });
      assert.equal(personaIdentityApply.statusCode, 200, personaIdentityApply.body);
      const keptIdentityBackups = await readdir(identityBackupsRoot);
      assert.equal(keptIdentityBackups.length, 3, "an identity repair must keep only the newest three backups");
      assert.equal(
        keptIdentityBackups.includes(personaIdentityApply.json().backup.id),
        true,
        "an identity repair must keep its own backup",
      );
      assert.equal(keptIdentityBackups.includes(staleBackupNames[0]!), false, "the oldest backup must be pruned");
      assert.deepEqual((await storageService.storage.getNote(personaIdentityCandidate.canonicalNoteId)).scope, {
        personaId: "persona-fixture",
        personaIds: ["persona-fixture"],
      });
      // A read failure's message names the absolute path, so the integrity report leaves it in the server log. The
      // identity-repair, repair and backup-restore responses carry the same report. A parse or schema error describes
      // the note, so its message stays.
      const ltmRoot = storageService.storage.root;
      const unreadableNote = join(ltmRoot, "vault", "characters", "char_nyra_persona_a.json");
      const unreadableEventLog = join(ltmRoot, "events", "log.jsonl");
      const unparsableNote = join(ltmRoot, "vault", "world", "world_unparsable.json");
      const schemaInvalidNote = join(ltmRoot, "vault", "world", "world_schema_invalid.json");
      await chmod(unreadableNote, 0o000);
      await chmod(unreadableEventLog, 0o000);
      await writeFile(unparsableNote, "{");
      await writeFile(
        schemaInvalidNote,
        JSON.stringify({ id: "world_schema_invalid", type: "world", status: "bogus" }),
      );
      let unreadableIntegrity: any;
      const besideDamaged: Record<string, any> = {};
      try {
        unreadableIntegrity = await app.inject({ method: "GET", url: "/api/long-term-memory/integrity", headers });
        // Readable but damaged notes do not take the rest of the vault, or a backup of it, down with them.
        await chmod(unreadableNote, 0o600);
        await chmod(unreadableEventLog, 0o600);
        for (const path of [
          "notes?limit=500",
          "scope-targets",
          "local-characters",
          "notes/story-timeline",
          "last-injection/no-recorded-recall",
          "backup/export",
        ])
          besideDamaged[path] = await app.inject({ method: "GET", url: `/api/long-term-memory/${path}`, headers });
        besideDamaged["backup/preview"] = await app.inject({
          method: "POST",
          url: "/api/long-term-memory/backup/preview",
          headers,
          payload: besideDamaged["backup/export"].json(),
        });
      } finally {
        await chmod(unreadableNote, 0o600);
        await chmod(unreadableEventLog, 0o600);
        await rm(unparsableNote);
        await rm(schemaInvalidNote);
      }
      for (const [path, response] of Object.entries(besideDamaged))
        assert.equal(response.statusCode, 200, `${path} beside damaged notes: ${response.body}`);
      const servedIds = besideDamaged["notes?limit=500"].json().map((note: any) => note.id);
      assert.ok(servedIds.includes("char_nyra_persona_a"), "the healthy notes are listed");
      assert.equal(servedIds.includes("world_schema_invalid"), false, "a damaged note is left out");
      const previewed = besideDamaged["backup/preview"].json();
      const exportedNotes = besideDamaged["backup/export"].json().notes;
      assert.deepEqual(
        exportedNotes.map((note: any) => note.id).sort(),
        [...servedIds].sort(),
        "the backup holds every healthy note and leaves the damaged ones out",
      );
      const exportedMemories = exportedNotes.filter((note: any) => note.type !== "source");
      assert.equal(previewed.incoming.notes, exportedMemories.length, "the preview counts memories, not imported text");
      assert.equal(previewed.current.notes, exportedMemories.length);
      assert.equal(unreadableIntegrity.statusCode, 200, unreadableIntegrity.body);
      const issueAt = (path: string) => unreadableIntegrity.json().issues.find((issue: any) => issue.path === path);
      assert.deepEqual(issueAt("vault/characters/char_nyra_persona_a.json"), {
        severity: "error",
        code: "malformed_note",
        path: "vault/characters/char_nyra_persona_a.json",
        message:
          "Note file vault/characters/char_nyra_persona_a.json could not be read or validated. Details are in the server log.",
      });
      assert.deepEqual(issueAt("events/log.jsonl"), {
        severity: "error",
        code: "event_log_unreadable",
        path: "events/log.jsonl",
        message: "Event log could not be read. Details are in the server log.",
      });
      assert.match(issueAt("vault/world/world_unparsable.json").message, /JSON/);
      assert.match(
        issueAt("vault/world/world_schema_invalid.json").message,
        /invalid_enum_value|invalid_value|Required/,
      );
      assert.equal(unreadableIntegrity.body.includes(ltmRoot), false, unreadableIntegrity.body);
      // An unexpected failure is logged, and the client gets the route's fallback, not the internal message.
      const failedIdentityApply = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/identity-repair/apply",
        headers,
        payload: {
          scope: { chatId: "chat-unreadable", chatIds: ["chat-unreadable"] },
          repairs: [
            {
              candidateId: "a".repeat(64),
              canonicalNoteId: "char_mara_legacy_a",
              excludedNoteIds: [],
              sectionChoices: [],
            },
          ],
        },
      });
      assert.equal(failedIdentityApply.statusCode, 500, failedIdentityApply.body);
      assert.deepEqual(failedIdentityApply.json(), {
        error: "Failed to repair long-term memory identities",
        code: "ltm_unexpected_failure",
      });
      assert.equal(
        loggedErrors.some((error) => error instanceof Error && error.message.includes("/private/marinara/chats.db")),
        true,
      );
      // A message written for users still reaches the client: fork review takes only thread and world memories.
      const characterForkPreview = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/fork-repair/preview",
        headers,
        payload: { noteIds: ["char_mara_legacy_a", "char_mara_legacy_b"] },
      });
      assert.equal(characterForkPreview.statusCode, 400, characterForkPreview.body);
      assert.deepEqual(characterForkPreview.json(), {
        error: "Only thread and world notes can be reviewed as forks.",
        code: "ltm_fork_selection_invalid",
      });
      const { rebuildAfterMutation, routeError } =
        await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/routes/shared.ts");
      const internalError = new Error("ENOENT: open '/private/path'");
      assert.deepEqual(routeError(internalError, "Fallback text"), {
        statusCode: 500,
        body: { error: "Fallback text", code: "ltm_unexpected_failure" },
      });
      assert.equal(loggedErrors.includes(internalError), true);
      // A library error that carries a code but no status is not a service error either.
      const socketError = Object.assign(new Error("connect ECONNREFUSED /private/socket"), {
        statusCode: undefined,
        code: "ECONNREFUSED",
      });
      assert.deepEqual(routeError(socketError, "Fallback text"), {
        statusCode: 500,
        body: { error: "Fallback text", code: "ltm_unexpected_failure" },
      });
      assert.equal(loggedErrors.includes(socketError), true);
      // Nor is one with a status and a code, such as Fastify's.
      const fastifyError = Object.assign(new Error("Request body is too large: /private/upload"), {
        statusCode: 413,
        code: "FST_ERR_CTP_BODY_TOO_LARGE",
      });
      assert.deepEqual(routeError(fastifyError, "Fallback text"), {
        statusCode: 500,
        body: { error: "Fallback text", code: "ltm_unexpected_failure" },
      });
      assert.equal(loggedErrors.includes(fastifyError), true);
      // A cancelled request has no reader and is not a failure, so it is not logged.
      const cancelled = Object.assign(new Error("Long-term memory import was cancelled."), { name: "AbortError" });
      assert.equal(routeError(cancelled, "Fallback text").body.error, "Fallback text");
      assert.equal(loggedErrors.includes(cancelled), false);
      const notADirectory = join(dataDir, "rebuild-root-file");
      await writeFile(notADirectory, "");
      assert.deepEqual(await rebuildAfterMutation(notADirectory), {
        status: "deferred",
        error: "Index rebuild failed",
      });
    }
    if (routeScenario === "all" || routeScenario === "imports") {
      const preview = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/preview",
        headers,
        payload: { source: "chats", limit: 10 },
      });
      assert.equal(preview.statusCode, 200, preview.body);
      const messagesPreview = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/preview",
        headers,
        payload: { source: "messages", limit: 10, scope: { chatId: "chat-a" } },
      });
      assert.equal(messagesPreview.statusCode, 200, messagesPreview.body);
      assert.deepEqual(
        messagesPreview.json().samples.map((sample: any) => sample.sourceId),
        ["chat-a:messages:message-a1"],
        "the messages source previews a chat's own messages through the route",
      );
      assert.equal(
        preview
          .json()
          .samples.some((sample: any) => sample.sourceId === "chat-a:summary-a" && sample.freshness === "new"),
        true,
      );
      assert.equal(
        preview.json().samples.some((sample: any) => sample.sourceId === "game-a:game-session-1"),
        true,
      );
      const firstSourcePage = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/preview",
        headers,
        payload: { source: "chats", limit: 1 },
      });
      assert.equal(firstSourcePage.statusCode, 200, firstSourcePage.body);
      assert.equal(firstSourcePage.json().hasMore, true);
      const sourceCursor = firstSourcePage.json().nextCursor;
      const nextSourcePage = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/preview",
        headers,
        payload: { source: "chats", limit: 1, cursor: sourceCursor, query: "  " },
      });
      assert.equal(nextSourcePage.statusCode, 200, nextSourcePage.body);
      assert.notEqual(nextSourcePage.json().samples[0].sourceId, firstSourcePage.json().samples[0].sourceId);
      for (const payload of [
        { source: "chats", cursor: "malformed-cursor" },
        { source: "characters", cursor: sourceCursor },
        { source: "chats", cursor: sourceCursor, query: "different search" },
        { source: "chats", cursor: sourceCursor, mode: "roleplay" },
        { source: "chats", cursor: sourceCursor, sourceScope: { chatId: "chat-a" } },
      ]) {
        const invalidPage = await app.inject({
          method: "POST",
          url: "/api/long-term-memory/import/preview",
          headers,
          payload,
        });
        assert.equal(invalidPage.statusCode, 400, invalidPage.body);
        assert.equal(invalidPage.json().code, "ltm_invalid_source_cursor");
      }
      const invalidLoreCursor = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/lorebooks/preview",
        headers,
        payload: { cursor: "malformed-cursor" },
      });
      assert.equal(invalidLoreCursor.statusCode, 400, invalidLoreCursor.body);
      assert.equal(invalidLoreCursor.json().code, "ltm_invalid_source_cursor");
      const excludedByChatIds = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/preview",
        headers,
        payload: { source: "chats", limit: 10, scope: { chatIds: ["chat-b"] } },
      });
      assert.equal(
        excludedByChatIds
          .json()
          .samples.some(
            (sample: any) => sample.sourceId.startsWith("chat-a:") || sample.sourceId.startsWith("game-a:"),
          ),
        false,
      );
      const excludedByGroup = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/preview",
        headers,
        payload: {
          source: "chats",
          limit: 10,
          scope: { groupId: "other-group" },
        },
      });
      assert.equal(excludedByGroup.json().samples.length, 0);
      const branchPreview = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/preview",
        headers,
        payload: {
          source: "chats",
          limit: 10,
          scope: { chatIds: ["chat-a"], groupId: "observatory-branches" },
        },
      });
      assert.equal(
        branchPreview.json().samples.some((sample: any) => sample.sourceId === "chat-a:summary-a"),
        true,
      );
      assert.equal(
        branchPreview.json().samples.some((sample: any) => sample.sourceId === "game-a:game-session-1"),
        true,
      );
      const branchSourceId = branchPreview
        .json()
        .samples.find((sample: any) => sample.sourceId === "game-a:game-session-1").sourceId;
      const currentChatOnlyImport = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "chats",
          sourceIds: [branchSourceId],
          chatId: "chat-a",
          extract: false,
        },
      });
      assert.equal(currentChatOnlyImport.statusCode, 200, currentChatOnlyImport.body);
      assert.deepEqual(currentChatOnlyImport.json().missingSourceIds, [branchSourceId]);
      const scopedBranchImport = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "chats",
          sourceIds: [branchSourceId],
          chatId: "chat-a",
          scope: { groupId: "observatory-branches" },
          destinationScope: {
            groupId: "observatory-branches",
            groupIds: ["observatory-branches"],
            chatIds: ["chat-a", "game-a"],
          },
          extract: false,
        },
      });
      assert.equal(scopedBranchImport.statusCode, 200, scopedBranchImport.body);
      assert.deepEqual(
        scopedBranchImport.json().imported.map((item: any) => item.sourceId),
        [branchSourceId],
      );
      const explicitAllWithChatContext = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "chats",
          sourceIds: [branchSourceId],
          chatId: "chat-a",
          sourceScope: {},
          destinationScope: {
            groupId: "observatory-branches",
            groupIds: ["observatory-branches"],
            chatIds: ["chat-a", "game-a"],
          },
          extract: false,
        },
      });
      assert.equal(explicitAllWithChatContext.statusCode, 200, explicitAllWithChatContext.body);
      assert.deepEqual(
        explicitAllWithChatContext.json().imported.map((item: any) => item.sourceId),
        [branchSourceId],
      );
      const gamePreview = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/preview",
        headers,
        payload: { source: "chats", limit: 10, mode: "game" },
      });
      assert.equal(gamePreview.statusCode, 200, gamePreview.body);
      assert.ok(gamePreview.json().samples.length > 0);
      assert.equal(
        gamePreview.json().samples.every((sample: any) => sample.sourceId === "game-a:game-session-1"),
        true,
      );
      chats[0].metadata.summaryEntries.push({
        id: "summary-provider-fail",
        content: "A provider preflight must fail before this source is written.",
        enabled: true,
      });
      const failedProvider = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "chats",
          sourceIds: ["chat-a:summary-provider-fail"],
          model: "missing-model",
          destinationScope: { chatId: "chat-a", chatIds: ["chat-a"] },
        },
      });
      assert.equal(failedProvider.statusCode, 400, failedProvider.body);
      assert.equal(failedProvider.json().code, "ltm_model_configuration");
      assert.equal(failedProvider.json().error, "Language model connection not found: connection-a");
      const brokenProvider = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "chats",
          sourceIds: ["chat-a:summary-provider-fail"],
          model: "corrupt-key-import",
          destinationScope: { chatId: "chat-a", chatIds: ["chat-a"] },
        },
      });
      assert.equal(brokenProvider.statusCode, 500, brokenProvider.body);
      assert.deepEqual(brokenProvider.json(), {
        error: "Failed to import long-term memory sources",
        code: "ltm_unexpected_failure",
      });
      assert.equal(
        loggedErrors.some(
          (error) => error instanceof Error && error.message.includes("/private/marinara/corrupt-key-import/"),
        ),
        true,
      );
      assert.equal(
        (await storageService.storage.listNotes({ type: "source" })).some(
          (note: any) => note.provenance?.entryId === "summary-provider-fail",
        ),
        false,
      );
      const importCalls = modelCalls;
      const importedChat = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "chats",
          sourceIds: ["chat-a:summary-a", "missing:summary"],
          importConcurrency: 2,
          destinationScope: { chatIds: ["chat-a", "chat-b"] },
        },
      });
      assert.equal(importedChat.statusCode, 200, importedChat.body);
      assert.equal(importedChat.json().batchStatus, "partial_success");
      assert.deepEqual(importedChat.json().missingSourceIds, ["missing:summary"]);
      assert.equal(importedChat.json().imported[0]?.extractionMethod, "llm");
      assert.equal(modelCalls, importCalls + 1);
      assert.equal(completionOptions.at(-1)?.maxTokens, 4_000);
      assert.equal(completionOptions.at(-1)?.temperature, 0);
      assert.equal(completionOptions.at(-1)?.reasoningEffort, "low");
      assert.equal(completionOptions.at(-1)?.verbosity, "low");
      assert.equal(completionOptions.at(-1)?.responseFormat?.type, "json_schema");
      assert.equal("model" in completionOptions.at(-1), false);
      assert.equal("stream" in completionOptions.at(-1), false);
      assert.equal(
        completionMessages
          .at(-1)
          .some((message: any) => message.content.includes("Mara seals the observatory gate at dusk.")),
        true,
      );
      const importedChatNote = importedChat.json().imported[0].note;
      const currentChatPreview = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/preview",
        headers,
        payload: { source: "chats", limit: 100 },
      });
      const currentChatSample = currentChatPreview
        .json()
        .samples.find((sample: any) => sample.sourceId === "chat-a:summary-a");
      assert.equal(currentChatSample.status, "imported");
      assert.ok(currentChatPreview.json().totals.imported > 0);
      // On its own the import keeps all three units. In the full run an earlier step makes Mara ambiguous, so the
      // character unit waits in Review; either way the finished reading is current and is not read again.
      assert.equal(currentChatSample.freshness, "current");
      if (routeScenario !== "imports") {
        assert.deepEqual(
          importedChat.json().imported[0]?.outcome?.droppedCandidates.map((candidate: any) => candidate.validatorCode),
          ["ambiguous_subject_identity"],
        );
      }
      assert.equal(currentChatSample.existingNoteId, importedChatNote.id);
      const destinationChatPreview = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/preview",
        headers,
        payload: {
          source: "chats",
          limit: 100,
          sourceScope: { chatId: "chat-b", chatIds: ["chat-b"] },
        },
      });
      assert.equal(destinationChatPreview.statusCode, 200, destinationChatPreview.body);
      assert.equal(
        destinationChatPreview
          .json()
          .samples.some((sample: any) => sample.sourceId === "chat-a:summary-a" && sample.status === "imported"),
        false,
      );
      assert.equal(destinationChatPreview.json().totals.imported, 0);
      const destinationChatDetails = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-details",
        headers,
        payload: {
          source: "chats",
          sourceIds: ["chat-a:summary-a"],
          sourceScope: { chatId: "chat-a", chatIds: ["chat-a"] },
        },
      });
      assert.equal(destinationChatDetails.statusCode, 200, destinationChatDetails.body);
      assert.deepEqual(destinationChatDetails.json().missingSourceIds, []);
      assert.equal(destinationChatDetails.json().details[0]?.existingNoteId, importedChatNote.id);
      const refreshedDestinationChat = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "chats",
          sourceIds: ["chat-a:summary-a"],
          sourceScope: { chatId: "chat-a", chatIds: ["chat-a"] },
          destinationScope: { chatIds: ["chat-a", "chat-b"] },
          extract: false,
        },
      });
      assert.equal(refreshedDestinationChat.statusCode, 200, refreshedDestinationChat.body);
      assert.deepEqual(refreshedDestinationChat.json().missingSourceIds, []);
      chats[0].metadata.summaryEntries.push({
        id: "summary-provenance-fallback",
        content: "A provenance fallback source remains imported.",
        enabled: true,
      });
      await storageService.storage.createNote({
        id: "source_provenance_fallback",
        title: "Fallback source",
        type: "source",
        status: "active",
        modes: ["roleplay"],
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        tags: ["source_summary", "imported_chat"],
        keywords: [],
        links: [],
        provenance: {
          kind: "chat_summary",
          sourceId: "chat-a",
          entryId: "summary-provenance-fallback",
        },
        sections: {
          source: {
            text: "Previously imported fallback text.",
            updatedAt: "2026-07-17T00:00:00.000Z",
            evidence: ["chat:chat-a", "summary_entry:summary-provenance-fallback"],
          },
        },
      });
      await storageService.storage.createNote({
        id: "source_duplicate_provenance",
        title: "Duplicate source",
        type: "source",
        status: "active",
        modes: ["roleplay"],
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        tags: ["source_summary", "imported_chat"],
        keywords: [],
        links: [],
        provenance: {
          kind: "chat_summary",
          sourceId: "chat-a",
          entryId: "summary-a",
        },
        sections: {
          source: {
            text: "Duplicate provenance must not beat the canonical ID.",
            updatedAt: "2026-07-17T00:00:00.000Z",
          },
        },
      });
      const provenancePreview = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/preview",
        headers,
        payload: { source: "chats", limit: 100 },
      });
      const fallbackSample = provenancePreview
        .json()
        .samples.find((sample: any) => sample.sourceId === "chat-a:summary-provenance-fallback");
      assert.equal(fallbackSample.status, "imported");
      assert.equal(fallbackSample.freshness, "extraction_incomplete");
      assert.equal(fallbackSample.existingNoteId, "source_provenance_fallback");
      assert.equal(
        provenancePreview.json().samples.find((sample: any) => sample.sourceId === "chat-a:summary-a").existingNoteId,
        importedChatNote.id,
      );
      await storageService.storage.updateNote(importedChatNote.id, {
        tags: [...importedChatNote.tags, "user_tag"],
        keywords: ["preserve-me"],
        links: [{ target: "world_route_fixture", relation: "evidenced_by" }],
        sections: {
          ...importedChatNote.sections,
          notes: {
            text: "User-owned section.",
            updatedAt: "2026-07-17T00:00:00.000Z",
          },
        },
      });
      const refreshedChat = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "chats",
          sourceIds: ["chat-a:summary-a"],
          extract: false,
          destinationScope: { chatIds: ["chat-a", "chat-b"] },
        },
      });
      assert.equal(refreshedChat.statusCode, 200, refreshedChat.body);
      assert.equal(refreshedChat.json().imported[0].extractionStatus, "not_started");
      assert.equal(refreshedChat.json().imported[0].outcome.state, "no_suggestions_created");
      assert.equal(refreshedChat.json().imported[0].draft, null);
      assert.equal(modelCalls, importCalls + 1);
      const refreshedNote = refreshedChat.json().imported[0].note;
      assert.equal(refreshedNote.tags.includes("user_tag"), true);
      assert.deepEqual(refreshedNote.keywords, ["preserve-me"]);
      assert.deepEqual(refreshedNote.links, [{ target: "world_route_fixture", relation: "evidenced_by" }]);
      assert.equal(refreshedNote.sections.notes.text, "User-owned section.");
      // A source that cannot be written is listed with a message that points to the server log, not the cause.
      const storagePrototype = Object.getPrototypeOf(storageService.storage);
      const originalUpdateNote = storagePrototype.updateNote;
      const sourceWriteError = new Error("EACCES: open '/private/marinara/source_chat_a.json'");
      storagePrototype.updateNote = async () => {
        throw sourceWriteError;
      };
      let failedSourceWrite: any;
      try {
        failedSourceWrite = await app.inject({
          method: "POST",
          url: "/api/long-term-memory/import/source-notes",
          headers,
          payload: {
            source: "chats",
            sourceIds: ["chat-a:summary-a"],
            extract: false,
            destinationScope: { chatIds: ["chat-a", "chat-b"] },
          },
        });
      } finally {
        storagePrototype.updateNote = originalUpdateNote;
      }
      assert.equal(failedSourceWrite.statusCode, 200, failedSourceWrite.body);
      assert.deepEqual(failedSourceWrite.json().writeFailures[0].error, {
        code: "source_write_failed",
        message: "Failed to write imported source note. Details are in the server log.",
      });
      assert.equal(loggedErrors.includes(sourceWriteError), true);
      chats[0].metadata.summaryEntries.push({
        id: "summary-empty-response",
        content: "An empty provider response must remain retryable.",
        enabled: true,
      });
      emptyModelResponse = true;
      const emptyResponseImport = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "chats",
          sourceIds: ["chat-a:summary-empty-response"],
          destinationScope: { chatId: "chat-b", chatIds: ["chat-b"] },
        },
      });
      emptyModelResponse = false;
      assert.equal(emptyResponseImport.statusCode, 200, emptyResponseImport.body);
      assert.equal(emptyResponseImport.json().imported[0].extractionStatus, "failed");
      assert.equal(emptyResponseImport.json().imported[0].error.code, "ltm_model_output_empty");
      assert.match(emptyResponseImport.json().imported[0].error.message, /empty_output/u);
      assert.equal(emptyResponseImport.json().imported[0].retryable, true);
      assert.equal(emptyResponseImport.json().imported[0].draft, null);
      assert.equal(emptyResponseImport.json().counts.sourceNotesWritten, 1);
      const emptyResponsePreview = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/preview",
        headers,
        payload: { source: "chats", limit: 100 },
      });
      const emptyResponseSample = emptyResponsePreview
        .json()
        .samples.find((sample: any) => sample.sourceId === "chat-a:summary-empty-response");
      assert.equal(emptyResponseSample.freshness, "extraction_incomplete");
      chats[0].metadata.summaryEntries.push({
        id: "summary-truncated-response",
        content: "A token-limited extraction keeps its complete prefix retryable.",
        enabled: true,
      });
      truncatedModelResponse = true;
      const truncatedResponseImport = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "chats",
          sourceIds: ["chat-a:summary-truncated-response"],
          destinationScope: { chatId: "chat-b", chatIds: ["chat-b"] },
        },
      });
      truncatedModelResponse = false;
      assert.equal(truncatedResponseImport.statusCode, 200, truncatedResponseImport.body);
      assert.equal(truncatedResponseImport.json().imported[0].extractionStatus, "incomplete");
      assert.equal(truncatedResponseImport.json().imported[0].retryable, true);
      assert.equal(truncatedResponseImport.json().imported[0].draft?.status, "pending");
      assert.equal(truncatedResponseImport.json().imported[0].appliedMutationIds.length, 0);
      chats[0].metadata.summaryEntries.push({
        id: "summary-legacy",
        content: "Legacy identity should migrate to canonical provenance.",
        enabled: true,
      });
      const legacyId = `source_import_chat_observatory_${createHash("sha256").update("chat-a:summary-legacy").digest("hex").slice(0, 10)}`;
      await storageService.storage.createNote({
        id: legacyId,
        title: "Legacy chat",
        type: "source",
        status: "active",
        modes: ["roleplay"],
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        tags: ["source_summary", "imported_chat", "legacy_tag"],
        keywords: ["legacy"],
        links: [],
        provenance: {
          kind: "chat_summary",
          sourceId: "chat-a",
          entryId: "summary-legacy",
        },
        sections: {
          source: { text: "Old text.", updatedAt: "2026-07-17T00:00:00.000Z" },
        },
      });
      const migrated = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "chats",
          sourceIds: ["chat-a:summary-legacy"],
          destinationScope: { chatId: "chat-a", chatIds: ["chat-a"] },
        },
      });
      assert.equal(migrated.statusCode, 200, migrated.body);
      assert.notEqual(migrated.json().imported[0].note.id, legacyId);
      assert.equal(await storageService.storage.getNote(legacyId), null);
      assert.equal(migrated.json().imported[0].note.tags.includes("legacy_tag"), true);
      const gameCalls = modelCalls;
      const gameResolutions = modelRequests.length;
      const importedGame = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "chats",
          sourceIds: ["game-a:game-session-1"],
          applyLowRisk: true,
          destinationScope: {
            groupId: "observatory-branches",
            groupIds: ["observatory-branches"],
            chatIds: ["chat-a", "game-a"],
          },
        },
      });
      assert.equal(importedGame.statusCode, 200, importedGame.body);
      assert.equal(importedGame.json().imported[0]?.extractionMethod, "deterministic");
      assert.equal(importedGame.json().imported[0]?.extractionStatus, "succeeded");
      assert.equal(modelCalls, gameCalls);
      assert.equal(modelRequests.length, gameResolutions);
      assert.match(
        importedGame.json().imported[0].note.sections.source.text,
        /Summary:\nThe party discovered the Moon Vault\./,
      );
      assert.match(
        importedGame.json().imported[0].note.sections.source.text,
        /Party state:\nThe party holds the cobalt key\./,
      );
      assert.equal(importedGame.json().imported[0].draft.mutations.length > 0, true);
      const { configurePackageRuntime } =
        await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/package-runtime.ts");
      releaseRuntimeOverride = configurePackageRuntime({
        root: join(ltmStore, "long-term-memory"),
        files: ltmPackageFiles(dataDir),
        logger: {
          debug() {},
          info() {},
          warn(...args: any[]) {
            refineWarnings.push(args.map((value) => (value instanceof Error ? value.message : value)));
          },
          // The full suite runs the drafts scenario under this runtime, and it checks a logged error.
          error(error: unknown) {
            loggedErrors.push(error);
          },
          debugOverride() {},
        },
        isDebugAgentsEnabled() {
          return true;
        },
        languageModels: {
          async resolveForRequest(request: any) {
            modelRequests.push(request);
            return {
              name: "RefineFixture",
              connectionId: request.connectionId ?? request.chatConnectionId ?? "connection-a",
              model: request.model ?? "refine-model",
              maxContext: 32_000,
              maxOutputTokens: 4_000,
              async chatComplete(messages: any[], options: any) {
                modelCalls += 1;
                completionOptions.push(options);
                if (failGameRefine) throw new Error("Fixture refine failure");
                if (abortInFlight) {
                  abortReachedChatComplete = true;
                  notifyAbortChatComplete?.();
                  return new Promise((_resolve, reject) => {
                    if (options.signal?.aborted) {
                      reject(new Error("aborted"));
                      return;
                    }
                    options.signal?.addEventListener(
                      "abort",
                      () => {
                        reject(new Error("aborted"));
                      },
                      { once: true },
                    );
                  });
                }
                // Match the summary text: the request no longer carries summary entry ids.
                const isCrossScope = messages.some(
                  (message: any) =>
                    typeof message.content === "string" &&
                    (message.content.includes("inherit the chat persona") ||
                      message.content.includes("chat-only availability") ||
                      message.content.includes("destination")),
                );
                return {
                  content: JSON.stringify({
                    summary: "Extracted Moon Vault discovery.",
                    units: isCrossScope
                      ? [
                          {
                            id: "10000000-0000-4000-8000-000000000010",
                            bucket: "world_fact",
                            subjectId: "cross_scope_target",
                            subjectName: "Cross Scope Target",
                            sectionKey: "facts",
                            claimKind: "static",
                            text: "Cross scope fact.",
                            confidence: 0.9,
                            salience: 0.8,
                            status: "active",
                            links: [],
                          },
                        ]
                      : [],
                  }),
                  finishReason: "stop",
                };
              },
              fitContext(messages: any[], options: any) {
                return {
                  messages,
                  maxTokens: options.maxTokens,
                  estimatedTokensBefore: 100,
                  estimatedTokensAfter: 100,
                  trimmed: false,
                };
              },
            };
          },
        },
        resources: {
          async listCharacters() {
            return [
              {
                id: "character-mara",
                data: {
                  name: "Mara",
                  alternate_greetings: JSON.stringify(["Welcome to the observatory."]),
                },
                comment: "",
              },
            ];
          },
          async listPersonas() {
            return [];
          },
          async listLorebooks() {
            return [
              {
                id: "lorebook-a",
                data: {
                  name: "Scoped Lore",
                  description: "A scoped lorebook description.",
                  category: "npc",
                  chatId: "chat-a",
                  characterIds: ["character-mara"],
                  tags: ["Cobalt Lore", "T".repeat(140)],
                },
                entries: [
                  {
                    id: "entry-a",
                    name: "Gate",
                    content: "The cobalt gate opens only at dusk.",
                  },
                  {
                    id: "entry-large",
                    name: "Gate",
                    content: largeLoreEntry,
                  },
                  {
                    id: "description",
                    name: "Recorded Description",
                    content: "A real entry may use the synthetic description ID.",
                  },
                ],
              },
              {
                id: "lorebook-empty",
                data: {
                  name: "Scoped Lore",
                  category: "empty",
                  tags: [],
                },
                entries: [],
              },
            ];
          },
        },
        persistence: {
          async getChat(chatId: string) {
            return chats.find((chat) => chat.id === chatId) ?? null;
          },
          async listChats() {
            return chats;
          },
        },
      });
      const lorePreview = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/preview",
        headers,
        payload: { source: "lorebooks", limit: 10 },
      });
      assert.equal(lorePreview.statusCode, 200, lorePreview.body);
      const groupedLorePreview = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/lorebooks/preview",
        headers,
        payload: {},
      });
      assert.equal(groupedLorePreview.statusCode, 200, groupedLorePreview.body);
      assert.equal(groupedLorePreview.json().counts.books, 2);
      assert.equal(groupedLorePreview.json().counts.entries, 4);
      assert.equal(groupedLorePreview.json().counts.candidates, 5);
      const groupedScopedLore = groupedLorePreview.json().books.find((book: any) => book.id === "lorebook-a");
      const groupedEmptyLore = groupedLorePreview.json().books.find((book: any) => book.id === "lorebook-empty");
      assert.equal(groupedScopedLore.name, groupedEmptyLore.name);
      assert.notEqual(groupedScopedLore.id, groupedEmptyLore.id);
      assert.equal(groupedScopedLore.tags[1].length, 120);
      assert.equal(
        new Set(groupedScopedLore.entries.map((entry: any) => entry.id)).size,
        groupedScopedLore.entries.length,
      );
      assert.deepEqual(groupedEmptyLore.entries, []);
      assert.deepEqual(groupedEmptyLore.counts, {
        entries: 0,
        candidates: 0,
        pending: 0,
        imported: 0,
      });
      const groupedLargeEntry = groupedScopedLore.entries.find((entry: any) => entry.id === "entry-large");
      assert.equal(groupedLargeEntry.name, "Gate");
      assert.equal(groupedLargeEntry.candidateCount, 2);
      assert.equal(groupedLargeEntry.candidates.length, 2);
      assert.equal(
        groupedLargeEntry.candidates.every((candidate: any) => candidate.snippet.length <= 203),
        true,
      );
      const groupedImportSourceId = groupedScopedLore.entries.find((entry: any) => entry.id === "entry-a").candidates[0]
        .sourceId;
      const loreImport = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "lorebooks",
          sourceIds: [groupedImportSourceId],
          destinationScope: {
            chatId: "chat-a",
            chatIds: ["chat-a"],
            characterIds: ["character-mara"],
          },
        },
      });
      assert.equal(loreImport.statusCode, 200, loreImport.body);
      assert.deepEqual(loreImport.json().imported[0].note.scope, {
        chatId: "chat-a",
        chatIds: ["chat-a"],
        characterIds: ["character-mara"],
      });
      assert.equal(loreImport.json().imported[0].note.tags.includes("cobalt_lore"), true);
      const groupedAfterImport = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/lorebooks/preview",
        headers,
        payload: {},
      });
      const importedGroupedCandidate = groupedAfterImport
        .json()
        .books.find((book: any) => book.id === "lorebook-a")
        .entries.find((entry: any) => entry.id === "entry-a").candidates[0];
      assert.equal(importedGroupedCandidate.status, "imported");
      assert.equal(importedGroupedCandidate.freshness, "current");
      const characterPreview = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/preview",
        headers,
        payload: { source: "characters", limit: 10 },
      });
      assert.match(characterPreview.json().samples[0].snippet, /Welcome to the observatory/);
      const firstGameNote = importedGame.json().imported[0].note;
      const firstGameFingerprint = firstGameNote.extractionFingerprint;
      const currentGamePreview = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/preview",
        headers,
        payload: { source: "chats", limit: 100 },
      });
      const currentGameSample = currentGamePreview
        .json()
        .samples.find((sample: any) => sample.sourceId === "game-a:game-session-1");
      assert.equal(currentGameSample.status, "imported");
      assert.equal(currentGameSample.freshness, "current");
      const contextGamePreview = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/preview",
        headers,
        payload: {
          source: "chats",
          limit: 100,
          scope: {
            chatIds: ["game-a", "chat-a"],
            groupId: "observatory-branches",
          },
        },
      });
      const contextGameSample = contextGamePreview
        .json()
        .samples.find((sample: any) => sample.sourceId === "game-a:game-session-1");
      assert.equal(contextGameSample.status, "imported");
      assert.equal(contextGameSample.freshness, "current");
      const changedGameCalls = modelCalls;
      chats.find((chat) => chat.id === "game-a").metadata.gamePreviousSessionSummaries[0].summary =
        "The party discovered the changed Moon Vault beneath the observatory.";
      const changedGamePreview = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/preview",
        headers,
        payload: { source: "chats", limit: 100 },
      });
      const changedGameSample = changedGamePreview
        .json()
        .samples.find((sample: any) => sample.sourceId === "game-a:game-session-1");
      assert.equal(changedGameSample.status, "imported");
      assert.equal(changedGameSample.freshness, "source_updated");
      const changedGame = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "chats",
          sourceIds: ["game-a:game-session-1"],
          destinationScope: {
            groupId: "observatory-branches",
            groupIds: ["observatory-branches"],
            chatIds: ["chat-a", "game-a"],
          },
        },
      });
      assert.equal(changedGame.statusCode, 200, changedGame.body);
      assert.match(changedGame.json().imported[0].note.sections.source.text, /changed Moon Vault/);
      assert.notDeepEqual(changedGame.json().imported[0].note.extractionFingerprint, firstGameFingerprint);
      assert.equal(modelCalls, changedGameCalls);
      const enabledRefine = await app.inject({
        method: "PUT",
        url: "/api/long-term-memory/extraction-settings",
        headers,
        payload: { version: 1, useExtractionAgentOnGameMode: true },
      });
      assert.equal(enabledRefine.statusCode, 200, enabledRefine.body);
      assert.equal(enabledRefine.json().useExtractionAgentOnGameMode, true);
      const extractionTemplates = await app.inject({
        method: "PUT",
        url: "/api/long-term-memory/extraction-settings",
        headers,
        payload: {
          promptTemplates: [
            {
              id: "roleplay_custom",
              name: "Roleplay custom",
              prompt: "Use only verified facts.",
            },
          ],
          activePromptTemplateIdsByMode: { roleplay: "roleplay_custom" },
        },
      });
      assert.equal(extractionTemplates.statusCode, 200, extractionTemplates.body);
      const extractionPatch = await app.inject({
        method: "PUT",
        url: "/api/long-term-memory/extraction-settings",
        headers,
        payload: { temperature: 0.4 },
      });
      assert.equal(extractionPatch.statusCode, 200, extractionPatch.body);
      const savedConnection = await app.inject({
        method: "PUT",
        url: "/api/long-term-memory/extraction-settings",
        headers,
        payload: { connectionId: "saved-extraction-connection" },
      });
      assert.equal(savedConnection.statusCode, 200, savedConnection.body);
      assert.equal(savedConnection.json().connectionId, "saved-extraction-connection");
      assert.equal(extractionPatch.json().useExtractionAgentOnGameMode, true);
      assert.deepEqual(extractionPatch.json().promptTemplates, extractionTemplates.json().promptTemplates);
      const savedConnectionRun = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/source_route_extract/extract",
        headers,
        payload: { chatId: "chat-a" },
      });
      assert.equal(savedConnectionRun.statusCode, 200, savedConnectionRun.body);
      assert.equal(modelRequests.at(-1)?.connectionId, "saved-extraction-connection");
      const resetSavedConnection = await app.inject({
        method: "PUT",
        url: "/api/long-term-memory/extraction-settings",
        headers,
        payload: { connectionId: null },
      });
      assert.equal(resetSavedConnection.statusCode, 200, resetSavedConnection.body);
      assert.equal(resetSavedConnection.json().connectionId, null);
      assert.equal(
        ltmExtractionSettingsSchema.parse(extractionPatch.json()).temperature,
        extractionPatch.json().temperature,
      );
      assert.equal(
        ltmExtractionSettingsPatchSchema.parse({
          activePromptTemplateIdsByMode: { game: "stored_elsewhere" },
        }).activePromptTemplateIdsByMode?.game,
        "stored_elsewhere",
      );
      const disabledExtraction = await app.inject({
        method: "PUT",
        url: "/api/long-term-memory/extraction-settings",
        headers,
        payload: { reasoningEffort: "none", verbosity: "none" },
      });
      assert.equal(disabledExtraction.statusCode, 200, disabledExtraction.body);
      assert.equal(disabledExtraction.json().reasoningEffort, "none");
      assert.equal(disabledExtraction.json().verbosity, "none");
      const disabledExtractionRun = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/source_route_extract/extract",
        headers,
        payload: { chatId: "chat-a" },
      });
      assert.equal(disabledExtractionRun.statusCode, 200, disabledExtractionRun.body);
      assert.equal("reasoningEffort" in completionOptions.at(-1), false);
      assert.equal("verbosity" in completionOptions.at(-1), false);
      const restoredExtraction = await app.inject({
        method: "PUT",
        url: "/api/long-term-memory/extraction-settings",
        headers,
        payload: { reasoningEffort: "low", verbosity: "low" },
      });
      assert.equal(restoredExtraction.statusCode, 200, restoredExtraction.body);
      for (const schema of [ltmExtractionSettingsSchema, ltmExtractionSettingsPatchSchema]) {
        assert.throws(() => schema.parse({ unknownExtractionField: true }));
        assert.throws(() => schema.parse({ maxOutputTokens: 511 }));
        // Issue #1086 removed the broad existing-note prompt budget; a stale value
        // must be discarded, not rejected, and must never surface again.
        const migratedExistingNoteBudget = schema.parse({ version: 1, maxExistingNoteTokens: 4096 });
        assert.equal("maxExistingNoteTokens" in migratedExistingNoteBudget, false);
      }
      const legacyExistingNoteBudget = await app.inject({
        method: "PUT",
        url: "/api/long-term-memory/extraction-settings",
        headers,
        payload: { version: 1, maxExistingNoteTokens: 4096 },
      });
      assert.equal(legacyExistingNoteBudget.statusCode, 200, legacyExistingNoteBudget.body);
      assert.equal("maxExistingNoteTokens" in legacyExistingNoteBudget.json(), false);
      const invalidExtractionTemplate = await app.inject({
        method: "PUT",
        url: "/api/long-term-memory/extraction-settings",
        headers,
        payload: { activePromptTemplateIdsByMode: { game: "missing_template" } },
      });
      assert.equal(invalidExtractionTemplate.statusCode, 400, invalidExtractionTemplate.body);
      chats.find((chat) => chat.id === "game-a").metadata.gameJournal.quests[0].description =
        "Break the Seal remains open until the party finds the cobalt key and opens the observatory seal.";
      await storageService.storage.deleteNotesPermanently(["world_location_moon_vault", "thread_quest_seal"]);
      const refineCalls = modelCalls;
      const refineResolutions = modelRequests.length;
      const refinedGame = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "chats",
          sourceIds: ["game-a:game-session-1"],
          destinationScope: {
            groupId: "observatory-branches",
            groupIds: ["observatory-branches"],
            chatIds: ["chat-a", "game-a"],
          },
        },
      });
      assert.equal(refinedGame.statusCode, 200, refinedGame.body);
      assert.equal(refinedGame.json().imported[0]?.extractionStatus, "succeeded", refinedGame.body);
      assert.equal(modelRequests.length, refineResolutions + 1);
      assert.equal(modelCalls, refineCalls + 1, JSON.stringify(refineWarnings));
      assert.equal(refinedGame.json().imported[0].draft.summary, "Extracted Moon Vault discovery.", refinedGame.body);
      failGameRefine = true;
      const fallbackGame = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "chats",
          sourceIds: ["game-a:game-session-1"],
          destinationScope: {
            groupId: "observatory-branches",
            groupIds: ["observatory-branches"],
            chatIds: ["chat-a", "game-a"],
          },
        },
      });
      assert.equal(fallbackGame.statusCode, 200, fallbackGame.body);
      assert.equal(fallbackGame.json().imported[0].extractionStatus, "failed");
      assert.equal(fallbackGame.json().imported[0].retryable, true);
      // The provider's text stays out of the source's result, which points to the server log instead.
      assert.deepEqual(fallbackGame.json().imported[0].error, {
        code: "extract_failed",
        message: "Failed to extract imported source. Details are in the server log.",
      });
      failGameRefine = false;
      await app.inject({
        method: "PUT",
        url: "/api/long-term-memory/extraction-settings",
        headers,
        payload: { version: 1, useExtractionAgentOnGameMode: false },
      });
      chats[0].metadata.summaryEntries.push(
        {
          id: "summary-order-a",
          content: "The eastern annex contains an amber mechanism.",
          enabled: true,
        },
        {
          id: "summary-order-b",
          content: "The western annex contains an amber mechanism.",
          enabled: true,
        },
      );
      const ordered = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "chats",
          sourceIds: ["chat-a:summary-order-b", "chat-a:summary-order-a"],
          importConcurrency: 2,
          destinationScope: { chatId: "chat-a", chatIds: ["chat-a"] },
        },
      });
      assert.equal(ordered.statusCode, 200, ordered.body);
      assert.deepEqual(
        ordered.json().imported.map((item: any) => item.sourceId),
        ["chat-a:summary-order-b", "chat-a:summary-order-a"],
      );
      const { importPackageInterop } =
        await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/sources/interop.ts");
      chats[0].metadata.summaryEntries.push({
        id: "summary-aborted-new",
        content: "This source must never be persisted.",
        enabled: true,
      });
      const cancelledController = new AbortController();
      cancelledController.abort();
      await assert.rejects(
        importPackageInterop(
          {
            source: "chats",
            sourceIds: ["chat-a:summary-aborted-new"],
            limit: 100,
            importConcurrency: 1,
            destinationScope: { chatId: "chat-a", chatIds: ["chat-a"] },
          },
          storageService.root,
          cancelledController.signal,
        ),
        /cancelled/i,
      );
      assert.equal(
        (await storageService.storage.listNotes({ type: "source" })).some(
          (note: any) => note.provenance?.entryId === "summary-aborted-new",
        ),
        false,
      );
      chats[0].metadata.summaryEntries.push({
        id: "summary-aborted-in-flight",
        content: "This source reaches the model before cancellation.",
        enabled: true,
      });
      abortInFlight = true;
      const chatCompleteEntered = new Promise<void>((resolve) => {
        notifyAbortChatComplete = resolve;
      });
      const inFlightController = new AbortController();
      const inFlightImport = importPackageInterop(
        {
          source: "chats",
          sourceIds: ["chat-a:summary-aborted-in-flight"],
          limit: 100,
          importConcurrency: 1,
          destinationScope: { chatId: "chat-a", chatIds: ["chat-a"] },
          extract: true,
        },
        storageService.root,
        inFlightController.signal,
      );
      let cancellationTimeout: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          chatCompleteEntered,
          new Promise((_, reject) => {
            cancellationTimeout = setTimeout(
              () => reject(new Error("Timed out waiting for in-flight cancellation to enter chatComplete")),
              10_000,
            );
          }),
        ]);
      } finally {
        if (cancellationTimeout) clearTimeout(cancellationTimeout);
      }
      inFlightController.abort();
      const inFlightResult = await inFlightImport;
      abortInFlight = false;
      notifyAbortChatComplete = undefined;
      assert.equal(abortReachedChatComplete, true);
      assert.equal(inFlightResult.counts.cancelled, 1);
      const currentPreview = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/preview",
        headers,
        payload: { source: "chats", limit: 100 },
      });
      assert.equal(
        currentPreview
          .json()
          .samples.some((sample: any) => sample.sourceId === "game-a:game-session-1" && sample.freshness === "current"),
        true,
      );
    }
    if (routeScenario === "all") {
      const source = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes",
        headers,
        payload: {
          id: "source_route_review",
          title: "Draft source",
          type: "source",
          status: "active",
          modes: ["roleplay"],
          scope: { chatId: "chat-a", chatIds: ["chat-a"] },
          tags: ["source_summary"],
          keywords: [],
          links: [],
          sections: {
            source: {
              text: "The eastern gate is sealed at dusk.",
              updatedAt: "2026-07-17T00:00:00.000Z",
            },
          },
        },
      });
      assert.equal(source.statusCode, 400, source.body);
      await storageService.storage.createNote({
        id: "source_route_review",
        title: "Draft source",
        type: "source",
        status: "active",
        modes: ["roleplay"],
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        tags: ["source_summary", "imported_chat"],
        keywords: [],
        links: [],
        provenance: {
          kind: "chat_summary",
          sourceId: "chat-a",
          entryId: "route-review",
        },
        sections: {
          source: {
            text: "The eastern gate is sealed at dusk.",
            updatedAt: "2026-07-17T00:00:00.000Z",
          },
        },
      });
      await writeFile(join(storageService.root, "drafts", "malformed.json"), "{not-json", "utf8");
      const mutationId = "10000000-0000-4000-8000-000000000001";
      const eventMutationId = "10000000-0000-4000-8000-000000000002";
      const eventMutation = {
        id: eventMutationId,
        claimKind: "change",
        kind: "create_note",
        risk: "low",
        confidence: 0.9,
        summary: "Create gate event",
        evidence: ["source_note:source_route_review"],
        note: {
          id: "timeline_eastern_gate_sealed",
          title: "Eastern gate sealed",
          type: "timeline_event",
          status: "active",
          modes: ["roleplay"],
          scope: { chatId: "chat-a", chatIds: ["chat-a"] },
          tags: ["typed_memory", "timeline_event"],
          keywords: ["gate", "dusk"],
          links: [{ target: "source_route_review", relation: "extracted_from" }],
          sections: {
            event: {
              text: "The eastern gate was sealed at dusk.",
              updatedAt: "2026-07-17T00:00:00.000Z",
            },
          },
        },
      };
      const mutation = {
        id: mutationId,
        claimKind: "change",
        kind: "create_note",
        risk: "low",
        confidence: 0.9,
        summary: "Create gate fact",
        evidence: ["source_note:source_route_review"],
        note: {
          id: "world_eastern_gate",
          title: "Eastern gate",
          type: "world",
          status: "active",
          modes: ["roleplay"],
          scope: { chatId: "chat-a", chatIds: ["chat-a"] },
          tags: [],
          keywords: ["gate", "dusk"],
          links: [{ target: "timeline_eastern_gate_sealed", relation: "evidenced_by" }],
          sections: {
            facts: {
              text: "The eastern gate is sealed at dusk.",
              updatedAt: "2026-07-17T00:00:00.000Z",
            },
          },
        },
      };
      const draft = await storageService.drafts.createDraft({
        source: { sourceNoteId: "source_route_review", chatId: "chat-a" },
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        modes: ["roleplay"],
        summary: "Remember the gate schedule.",
        response: {
          summary: "Remember the gate schedule.",
          mutations: [eventMutation, mutation],
        },
      });
      await addRejectedSuggestions(
        {
          ...draft,
          extractionOutcome: {
            state: "partial_success",
            totalCandidates: 3,
            keptUnits: 2,
            droppedUnits: 1,
            droppedCandidates: [
              {
                index: 2,
                reason: "invalid_format",
                message: "Candidate was not valid memory data.",
                snippet: "A rejected gate detail.",
              },
            ],
            droppedCandidateDetailsTruncated: false,
          },
        } as any,
        storageService.root,
      );
      await addRejectedSuggestions(
        {
          ...draft,
          source: { sourceNoteId: "source_route_other", chatId: "chat-a" },
          extractionOutcome: {
            state: "partial_success",
            totalCandidates: 3,
            keptUnits: 2,
            droppedUnits: 1,
            droppedCandidates: [
              {
                index: 2,
                reason: "invalid_format",
                message: "Candidate was not valid memory data.",
                snippet: "A rejected gate detail from another source.",
              },
            ],
            droppedCandidateDetailsTruncated: false,
          },
        } as any,
        storageService.root,
      );
      const rejected = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/rejected-suggestions?sourceNoteId=source_route_review&chatId=chat-a",
        headers,
      });
      assert.equal(rejected.statusCode, 200, rejected.body);
      assert.equal(rejected.json().total, 1);
      const rejectedId = rejected.json().suggestions[0].id;
      const clearedOtherSource = await app.inject({
        method: "DELETE",
        url: "/api/long-term-memory/rejected-suggestions?sourceNoteId=source_route_other",
        headers,
      });
      assert.equal(clearedOtherSource.statusCode, 200, clearedOtherSource.body);
      assert.deepEqual(clearedOtherSource.json(), { deletedCount: 1, sourceNoteId: "source_route_other" });
      const repeatedOtherSourceClear = await app.inject({
        method: "DELETE",
        url: "/api/long-term-memory/rejected-suggestions?sourceNoteId=source_route_other",
        headers,
      });
      assert.deepEqual(repeatedOtherSourceClear.json(), { deletedCount: 0, sourceNoteId: "source_route_other" });
      assert.equal(
        (
          await app.inject({
            method: "GET",
            url: "/api/long-term-memory/rejected-suggestions?sourceNoteId=source_route_other",
            headers,
          })
        ).json().total,
        0,
      );
      assert.equal(
        (
          await app.inject({
            method: "DELETE",
            url: "/api/long-term-memory/rejected-suggestions",
            headers,
          })
        ).statusCode,
        400,
      );
      assert.equal(
        (
          await app.inject({
            method: "DELETE",
            url: "/api/long-term-memory/rejected-suggestions?sourceNoteId=not-a-uuid",
            headers,
          })
        ).statusCode,
        400,
      );
      const deletedRejected = await app.inject({
        method: "DELETE",
        url: `/api/long-term-memory/rejected-suggestions/${rejectedId}`,
        headers,
      });
      assert.deepEqual(deletedRejected.json(), { deleted: true, id: rejectedId });
      const repeatedRejectedDelete = await app.inject({
        method: "DELETE",
        url: `/api/long-term-memory/rejected-suggestions/${rejectedId}`,
        headers,
      });
      assert.deepEqual(repeatedRejectedDelete.json(), { deleted: false, id: rejectedId });
      await addRejectedSuggestions(
        {
          ...draft,
          extractionOutcome: {
            state: "partial_success",
            totalCandidates: 3,
            keptUnits: 2,
            droppedUnits: 1,
            droppedCandidates: [
              {
                index: 2,
                reason: "invalid_format",
                message: "Candidate was not valid memory data.",
                snippet: "A rejected gate detail.",
              },
            ],
            droppedCandidateDetailsTruncated: false,
          },
        } as any,
        storageService.root,
      );
      assert.equal(
        (
          await app.inject({
            method: "GET",
            url: "/api/long-term-memory/rejected-suggestions?chatId=chat-b",
            headers,
          })
        ).json().total,
        0,
      );
      assert.equal(
        (
          await app.inject({
            method: "DELETE",
            url: "/api/long-term-memory/rejected-suggestions/not-a-uuid",
            headers,
          })
        ).statusCode,
        400,
      );
      const review = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/drafts/review?sourceNoteId=source_route_review",
        headers,
      });
      assert.equal(review.statusCode, 200, review.body);
      assert.equal(review.json().counts.drafts, 1);
      assert.equal(review.json().sources[0]?.drafts[0]?.freshness, "fresh");
      assert.equal(
        review.json().sources[0]?.targets.some((target: any) => target.noteId === "world_eastern_gate"),
        true,
      );
      const preflight = await app.inject({
        method: "POST",
        url: `/api/long-term-memory/drafts/${draft.id}/preflight`,
        headers,
        payload: { mutationIds: [mutationId], bulk: false },
      });
      assert.equal(preflight.statusCode, 200, preflight.body);
      assert.deepEqual(preflight.json().blockedMutationIds, []);
      assert.deepEqual(preflight.json().readyMutationIds, [eventMutationId, mutationId]);
      assert.equal(preflight.json().rows.find((row: any) => row.mutationId === mutationId).status, "ready");
      const invalidPreflight = await app.inject({
        method: "POST",
        url: `/api/long-term-memory/drafts/${draft.id}/preflight`,
        headers,
        payload: { mutationIds: ["10000000-0000-4000-8000-000000000099"] },
      });
      assert.equal(invalidPreflight.statusCode, 409, invalidPreflight.body);
      assert.equal(invalidPreflight.json().code, "ltm_draft_mutation_missing");
      const blockedMutationId = "10000000-0000-4000-8000-000000000003";
      await storageService.storage.createNote({
        id: "source_route_blocked",
        title: "Blocked preflight source",
        type: "source",
        status: "active",
        modes: ["roleplay"],
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        tags: ["source_summary"],
        keywords: [],
        links: [],
        provenance: {
          kind: "chat_summary",
          sourceId: "chat-a",
          entryId: "entry-blocked",
        },
        sections: {
          source: {
            text: "A separate source for blocked preflight.",
            updatedAt: "2026-07-17T00:00:00.000Z",
          },
        },
      });
      const blockedDraft = await storageService.drafts.createDraft({
        source: { sourceNoteId: "source_route_blocked", chatId: "chat-a" },
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        modes: ["roleplay"],
        response: {
          summary: "Missing target preflight",
          mutations: [
            {
              id: blockedMutationId,
              claimKind: "change",
              kind: "add_link",
              risk: "medium",
              confidence: 0.8,
              summary: "Link to missing memory",
              evidence: ["source_note:source_route_blocked"],
              noteId: "world_eastern_gate",
              link: { target: "world_missing_target", relation: "evidenced_by" },
            },
          ],
        },
      });
      const blockedPreflight = await app.inject({
        method: "POST",
        url: `/api/long-term-memory/drafts/${blockedDraft.id}/preflight`,
        headers,
        payload: { mutationIds: [blockedMutationId] },
      });
      assert.equal(blockedPreflight.statusCode, 200, blockedPreflight.body);
      assert.deepEqual(blockedPreflight.json().blockedMutationIds, [blockedMutationId]);
      assert.equal(blockedPreflight.json().rows[0].status, "blocked");
      assert.match(blockedPreflight.json().rows[0].blockers[0].message, /link target not found/u);
      // An unexpected failure inside the check blocks the row without its message. Preflight's first read, before
      // the check, passes, so the failure comes from the check's own reads.
      const storagePrototype = Object.getPrototypeOf(storageService.storage);
      const originalGetNotesByIds = storagePrototype.getNotesByIds;
      const vaultReadError = new Error("EIO: read '/private/marinara/world_missing_target.json'");
      let preflightReads = 0;
      storagePrototype.getNotesByIds = async function (ids: string[]) {
        preflightReads += 1;
        if (preflightReads > 1 && ids.includes("world_missing_target")) throw vaultReadError;
        return originalGetNotesByIds.call(this, ids);
      };
      let unreadablePreflight: any;
      try {
        unreadablePreflight = await app.inject({
          method: "POST",
          url: `/api/long-term-memory/drafts/${blockedDraft.id}/preflight`,
          headers,
          payload: { mutationIds: [blockedMutationId] },
        });
      } finally {
        storagePrototype.getNotesByIds = originalGetNotesByIds;
      }
      assert.equal(unreadablePreflight.statusCode, 200, unreadablePreflight.body);
      assert.deepEqual(unreadablePreflight.json().rows[0].blockers, [
        {
          code: "preflight_blocked",
          message: "Long-term memory preflight failed. Details are in the server log.",
        },
      ]);
      assert.equal(loggedErrors.includes(vaultReadError), true);
      const emptyDraft = await storageService.drafts.createDraft({
        source: { sourceNoteId: "source_route_blocked", chatId: "chat-a" },
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        modes: ["roleplay"],
        response: { summary: "Empty pending draft", mutations: [] },
      });
      const emptyDraftAccept = await app.inject({
        method: "POST",
        url: `/api/long-term-memory/drafts/${emptyDraft.id}/accept`,
        headers,
        payload: {},
      });
      assert.equal(emptyDraftAccept.statusCode, 409, emptyDraftAccept.body);
      assert.equal(emptyDraftAccept.json().code, "ltm_draft_no_pending_mutations");
      const conflictMutationId = "10000000-0000-4000-8000-000000000004";
      await storageService.storage.createNote({
        id: "world_existing_conflict",
        title: "Existing conflicted memory",
        type: "world",
        status: "active",
        modes: ["roleplay"],
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        tags: [],
        keywords: ["gate"],
        links: [],
        conflicts: [
          {
            field: "facts",
            existing: "The gate is open.",
            proposed: "The gate is sealed.",
            resolution: "pending",
            policy: "manual_review",
          },
        ],
        sections: { facts: { text: "The gate is open.", updatedAt: "2026-07-17T00:00:00.000Z" } },
      });
      const conflictDraft = await storageService.drafts.createDraft({
        source: { sourceNoteId: "source_route_blocked", chatId: "chat-a" },
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        modes: ["roleplay"],
        response: {
          summary: "Pending conflict preflight",
          mutations: [
            {
              id: conflictMutationId,
              claimKind: "change",
              kind: "create_note",
              risk: "medium",
              confidence: 0.8,
              summary: "Create conflicted memory",
              evidence: ["source_note:source_route_blocked"],
              note: {
                id: "world_existing_conflict",
                title: "Eastern gate update",
                type: "world",
                status: "active",
                modes: ["roleplay"],
                scope: { chatId: "chat-a", chatIds: ["chat-a"] },
                tags: [],
                keywords: ["gate"],
                links: [],
                conflicts: [
                  {
                    field: "facts",
                    existing: "The gate is open.",
                    proposed: "The gate is sealed.",
                    resolution: "pending",
                    policy: "manual_review",
                  },
                ],
                sections: {
                  facts: {
                    text: "The eastern gate is sealed.",
                    updatedAt: "2026-07-17T00:00:00.000Z",
                  },
                },
              },
            },
          ],
        },
      });
      const conflictPreflight = await app.inject({
        method: "POST",
        url: `/api/long-term-memory/drafts/${conflictDraft.id}/preflight`,
        headers,
        payload: { mutationIds: [conflictMutationId] },
      });
      assert.equal(conflictPreflight.statusCode, 200, conflictPreflight.body);
      assert.equal(conflictPreflight.json().rows[0].status, "blocked");
      assert.equal(conflictPreflight.json().rows[0].blockers[0].code, "unresolved_conflict");
      const missingCreateConflictMutationId = "10000000-0000-4000-8000-000000000007";
      const missingCreateConflictDraft = await storageService.drafts.createDraft({
        source: { sourceNoteId: "source_route_blocked", chatId: "chat-a" },
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        modes: ["roleplay"],
        response: {
          summary: "Pending conflict on a new memory",
          mutations: [
            {
              id: missingCreateConflictMutationId,
              claimKind: "change",
              kind: "create_note",
              risk: "medium",
              confidence: 0.8,
              summary: "Create a new conflicted memory",
              evidence: ["source_note:source_route_blocked"],
              note: {
                id: "world_missing_create_conflict",
                title: "New conflicted memory",
                type: "world",
                status: "active",
                modes: ["roleplay"],
                scope: { chatId: "chat-a", chatIds: ["chat-a"] },
                tags: [],
                keywords: [],
                links: [],
                conflicts: [
                  {
                    field: "facts",
                    existing: "An earlier claim.",
                    proposed: "A new claim.",
                    resolution: "pending",
                    policy: "manual_review",
                  },
                ],
                sections: { facts: { text: "A new claim.", updatedAt: "2026-07-17T00:00:00.000Z" } },
              },
            },
          ],
        },
      });
      const missingCreateConflictPreflight = await app.inject({
        method: "POST",
        url: `/api/long-term-memory/drafts/${missingCreateConflictDraft.id}/preflight`,
        headers,
        payload: { mutationIds: [missingCreateConflictMutationId] },
      });
      assert.equal(missingCreateConflictPreflight.statusCode, 200, missingCreateConflictPreflight.body);
      assert.equal(missingCreateConflictPreflight.json().rows[0].targetId, "world_missing_create_conflict");
      assert.equal(missingCreateConflictPreflight.json().rows[0].blockers[0].code, "unresolved_conflict");
      const capSourceId = "source_route_cap";
      await storageService.storage.createNote({
        id: capSourceId,
        title: "Section cap source",
        type: "source",
        status: "active",
        modes: ["roleplay"],
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        tags: ["source_summary"],
        keywords: [],
        links: [],
        provenance: { kind: "chat_summary", sourceId: "chat-a", entryId: "entry-cap" },
        sections: { source: { text: "Section cap evidence.", updatedAt: "2026-07-17T00:00:00.000Z" } },
      });
      await storageService.storage.createNote({
        id: "world_section_cap",
        title: "Section cap target",
        type: "world",
        status: "active",
        modes: ["roleplay"],
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        tags: [],
        keywords: ["cap"],
        links: [],
        sections: { facts: { text: "x ".repeat(10_000), updatedAt: "2026-07-17T00:00:00.000Z" } },
      });
      const capMutationId = "10000000-0000-4000-8000-000000000005";
      const capDraft = await storageService.drafts.createDraft({
        source: { sourceNoteId: capSourceId, chatId: "chat-a" },
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        modes: ["roleplay"],
        response: {
          summary: "Section cap preflight",
          mutations: [
            {
              id: capMutationId,
              claimKind: "static",
              kind: "append_section",
              risk: "low",
              confidence: 0.8,
              summary: "Append beyond section cap",
              evidence: [`source_note:${capSourceId}`],
              noteId: "world_section_cap",
              sectionKey: "facts",
              text: "This addition exceeds the section limit.",
            },
          ],
        },
      });
      const capPreflight = await app.inject({
        method: "POST",
        url: `/api/long-term-memory/drafts/${capDraft.id}/preflight`,
        headers,
        payload: { mutationIds: [capMutationId] },
      });
      assert.equal(capPreflight.statusCode, 200, capPreflight.body);
      assert.equal(capPreflight.json().rows[0].status, "blocked");
      assert.equal(capPreflight.json().rows[0].blockers[0].code, "projection_limit_exceeded");
      const groundingSourceId = "source_route_grounding";
      await storageService.storage.createNote({
        id: groundingSourceId,
        title: "Grounding source",
        type: "source",
        status: "active",
        modes: ["roleplay"],
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        tags: ["source_summary"],
        keywords: [],
        links: [],
        provenance: { kind: "chat_summary", sourceId: "chat-a", entryId: "entry-grounding" },
        sections: { source: { text: "Grounding evidence.", updatedAt: "2026-07-17T00:00:00.000Z" } },
      });
      const groundingMutationId = "10000000-0000-4000-8000-000000000006";
      const groundingDraft = await storageService.drafts.createDraft({
        source: { sourceNoteId: groundingSourceId, chatId: "chat-a" },
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        modes: ["roleplay"],
        response: {
          summary: "Timeline grounding preflight",
          mutations: [
            {
              id: groundingMutationId,
              claimKind: "change",
              kind: "create_note",
              risk: "medium",
              confidence: 0.8,
              summary: "Create an ungrounded world change",
              evidence: [`source_note:${groundingSourceId}`],
              note: {
                id: "world_ungrounded_change",
                title: "Ungrounded change",
                type: "world",
                status: "active",
                modes: ["roleplay"],
                scope: { chatId: "chat-a", chatIds: ["chat-a"] },
                tags: [],
                keywords: ["grounding"],
                links: [],
                sections: {
                  facts: { text: "A changed fact without an event.", updatedAt: "2026-07-17T00:00:00.000Z" },
                },
              },
            },
          ],
        },
      });
      const groundingPreflight = await app.inject({
        method: "POST",
        url: `/api/long-term-memory/drafts/${groundingDraft.id}/preflight`,
        headers,
        payload: { mutationIds: [groundingMutationId] },
      });
      assert.equal(groundingPreflight.statusCode, 200, groundingPreflight.body);
      assert.equal(groundingPreflight.json().rows[0].status, "blocked");
      assert.equal(groundingPreflight.json().rows[0].blockers[0].code, "missing_timeline_grounding");
      assert.match(groundingPreflight.json().rows[0].blockers[0].message, /timeline event grounded/u);
      const expandedPreflightResponse = ltmDraftPreflightResponseSchema.parse({
        draftId: draft.id,
        selectedMutationIds: [mutationId],
        readyMutationIds: Array.from({ length: 1_001 }, () => mutationId),
        blockedMutationIds: [],
        autoIncludedMutationIds: [],
        rows: [],
      });
      assert.equal(expandedPreflightResponse.readyMutationIds.length, 1_001);
      assert.equal(
        (
          await app.inject({
            method: "GET",
            url: "/api/long-term-memory/drafts",
            headers,
          })
        ).statusCode,
        200,
      );
      const accepted = await app.inject({
        method: "POST",
        url: `/api/long-term-memory/drafts/${draft.id}/accept`,
        headers,
        payload: { mutationIds: [mutationId] },
      });
      assert.equal(accepted.statusCode, 200, accepted.body);
      assert.deepEqual(new Set(accepted.json().appliedMutationIds), new Set([eventMutationId, mutationId]));
      assert.equal(accepted.json().draft.status, "accepted");
      assert.equal(
        (await storageService.storage.getNote("world_eastern_gate"))?.sections.facts.text,
        "The eastern gate is sealed at dusk.",
      );
      assert.deepEqual(
        (await storageService.storage.getNote("world_eastern_gate"))?.links,
        [
          { target: "timeline_eastern_gate_sealed", relation: "evidenced_by" },
          { target: "source_route_review", relation: "extracted_from" },
        ],
        "accepted memories preserve their evidenced_by timeline link",
      );
      await storageService.drafts.updateDraftStatus(groundingDraft.id, "invalidated");
      const notesBeforeDismissal = await storageService.storage.listNotes();
      const invalidatedAccept = await app.inject({
        method: "POST",
        url: `/api/long-term-memory/drafts/${groundingDraft.id}/accept`,
        headers,
        payload: { mutationIds: [groundingMutationId] },
      });
      assert.equal(invalidatedAccept.statusCode, 409, invalidatedAccept.body);
      assert.equal(invalidatedAccept.json().code, "ltm_draft_invalidated");
      const unauthorizedDismissal = await app.inject({
        method: "DELETE",
        url: `/api/long-term-memory/drafts/${groundingDraft.id}`,
      });
      assert.equal(unauthorizedDismissal.statusCode, 403, unauthorizedDismissal.body);
      assert.ok(await storageService.drafts.getDraft(groundingDraft.id));
      const dismissed = await app.inject({
        method: "DELETE",
        url: `/api/long-term-memory/drafts/${groundingDraft.id}`,
        headers,
      });
      assert.equal(dismissed.statusCode, 200, dismissed.body);
      assert.deepEqual(dismissed.json(), { deleted: true, id: groundingDraft.id });
      assert.equal(await storageService.drafts.getDraft(groundingDraft.id), null);
      // A draft file that no longer parses can still be cleared: the source-note lookup is only for the hide step.
      const unreadableDraftId = "10000000-0000-4000-8000-0000000000aa";
      await writeFile(join(storageService.root, "drafts", `${unreadableDraftId}.json`), "{not-json", "utf8");
      const unreadableDismissed = await app.inject({
        method: "DELETE",
        url: `/api/long-term-memory/drafts/${unreadableDraftId}`,
        headers,
      });
      assert.equal(unreadableDismissed.statusCode, 200, unreadableDismissed.body);
      const reviewAfterDismissal = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/drafts/review?includeInvalidated=true",
        headers,
      });
      assert.equal(reviewAfterDismissal.statusCode, 200, reviewAfterDismissal.body);
      assert.equal(
        reviewAfterDismissal
          .json()
          .sources.some((source: any) => source.drafts.some((item: any) => item.draft.id === groundingDraft.id)),
        false,
      );
      assert.deepEqual(await storageService.storage.listNotes(), notesBeforeDismissal);
      assert.equal((await storageService.drafts.getDraft(draft.id)).status, "accepted");
    }
    if (routeScenario === "all" || routeScenario === "backup") {
      const integrity = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/integrity",
        headers,
      });
      assert.equal(integrity.statusCode, 200, integrity.body);
      assert.equal(integrity.json().ok, true);
      const backup = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/backup/export",
        headers,
      });
      assert.equal(backup.statusCode, 200, backup.body);
      assert.equal(backup.json().format, "marinara-long-term-memory");
      // Evidence is server-owned: the fixture model's fixed source_note evidence no longer rejects units from
      // other sources, and an unknown link target now removes only that link, so only format and identity
      // rejections remain.
      const expectedRejectedCount = routeScenario === "backup" ? 1 : 3;
      assert.equal(backup.json().rejectedSuggestions.length, expectedRejectedCount);
      const backupPreview = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/backup/preview",
        headers,
        payload: backup.json(),
      });
      assert.equal(backupPreview.statusCode, 200, backupPreview.body);
      assert.equal(backupPreview.json().incoming.notes > 0, true);
      assert.equal(backupPreview.json().incoming.rejectedSuggestions, expectedRejectedCount);
      assert.equal(backupPreview.json().current.rejectedSuggestions, expectedRejectedCount);
      const replacement = backup.json();
      const storyNoteIds = routeScenario === "backup" ? ["world_route_fixture", "source_route_story"] : [];
      const exportedStoryNotes = storyNoteIds.map((id) => replacement.notes.find((note: any) => note.id === id));
      if (routeScenario === "backup") {
        assert.equal(exportedStoryNotes[0]?.storyTime?.origin, "manual", "the export keeps a typed date");
        assert.equal(exportedStoryNotes[1]?.storyTimeScan?.jumps[0]?.unit, "week", "the export keeps a piece's scan");
      }
      replacement.notes = replacement.notes.filter(
        (note: any) => note.id === "world_route_fixture" || storyNoteIds.includes(note.id),
      );
      replacement.settings.global.someNewSetting = "newer-value";
      const imported = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/backup/import",
        headers,
        payload: replacement,
      });
      assert.equal(imported.statusCode, 200, imported.body);
      assert.equal(
        JSON.parse(await readFile(join(storageService.root, "config", "settings.json"), "utf8")).someNewSetting,
        "newer-value",
        "an imported setting this version does not know is skipped, and kept in the file for one that does",
      );
      for (const exported of exportedStoryNotes) {
        const restored = await storageService.storage.getNote(exported.id);
        assert.deepEqual(
          { storyTime: restored?.storyTime, storyTimeScan: restored?.storyTimeScan },
          { storyTime: exported.storyTime, storyTimeScan: exported.storyTimeScan },
          `${exported.id} keeps its story date through a backup`,
        );
      }
      assert.equal(
        (await storageService.storage.listNotes()).some((note: any) => note.id === "world_route_fixture"),
        true,
      );
      assert.equal(
        (
          await app.inject({
            method: "GET",
            url: "/api/long-term-memory/rejected-suggestions",
            headers,
          })
        ).json().total,
        expectedRejectedCount,
      );
      if (routeScenario === "backup") {
        const stopWordsBeforeReset = await app.inject({
          method: "PUT",
          url: "/api/long-term-memory/settings",
          headers,
          payload: { longTermMemoryStopWords: ["cobalt"] },
        });
        assert.equal(stopWordsBeforeReset.statusCode, 200, stopWordsBeforeReset.body);
        assert.equal(stopWordsBeforeReset.json().rebuild?.status, "complete");
      }
      const resetSettings = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/settings/reset",
        headers,
      });
      assert.equal(resetSettings.statusCode, 200, resetSettings.body);
      if (routeScenario === "backup") {
        assert.equal(
          resetSettings.json().rebuild?.status,
          "complete",
          "resetting index-affecting settings must rebuild the recall index before responding",
        );
        assert.deepEqual(
          (
            await app.inject({
              method: "GET",
              url: "/api/long-term-memory/settings",
              headers,
            })
          ).json().longTermMemoryStopWords,
          [],
        );
      }
      assert.equal(
        (
          await app.inject({
            method: "GET",
            url: "/api/long-term-memory/rejected-suggestions",
            headers,
          })
        ).json().total,
        expectedRejectedCount,
      );
      assert.equal((await storageService.storage.getNote("world_route_fixture"))?.id, "world_route_fixture");
    }
    if (routeScenario === "all") {
      const deletionFixture = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes",
        headers,
        payload: {
          id: "world_detail_route_fixture",
          title: "Detail route fixture",
          type: "world",
          status: "active",
          modes: ["roleplay"],
          scope: { chatId: "chat-a", chatIds: ["chat-a"] },
          tags: [],
          keywords: [],
          links: [],
          sections: {
            facts: { text: "A removable fact.", updatedAt: "2026-07-17T00:00:00.000Z" },
            history: { text: "A retained history.", updatedAt: "2026-07-17T00:00:00.000Z" },
          },
        },
      });
      assert.equal(deletionFixture.statusCode, 201, deletionFixture.body);
      const deletedDetail = await app.inject({
        method: "PATCH",
        url: "/api/long-term-memory/notes/world_detail_route_fixture",
        headers,
        payload: {
          sections: { history: deletionFixture.json().note.sections.history },
          removedSectionKeys: ["facts"],
        },
      });
      assert.equal(deletedDetail.statusCode, 200, deletedDetail.body);
      assert.deepEqual(Object.keys(deletedDetail.json().note.sections), ["history"]);
      const lastDetail = await app.inject({
        method: "PATCH",
        url: "/api/long-term-memory/notes/world_detail_route_fixture",
        headers,
        payload: { removedSectionKeys: ["history"] },
      });
      assert.equal(lastDetail.statusCode, 400, lastDetail.body);
      const unregisteredSectionRoute = await app.inject({
        method: "DELETE",
        url: "/api/long-term-memory/notes/world_detail_route_fixture/sections/history",
        headers,
      });
      assert.equal(unregisteredSectionRoute.statusCode, 404, unregisteredSectionRoute.body);
      const deletedAll = await app.inject({
        method: "DELETE",
        url: "/api/long-term-memory/data",
        headers,
      });
      assert.equal(deletedAll.statusCode, 200, deletedAll.body);
      assert.equal((await storageService.storage.listNotes()).length, 0);
      assert.equal(
        (
          await app.inject({
            method: "GET",
            url: "/api/long-term-memory/rejected-suggestions",
            headers,
          })
        ).json().total,
        0,
      );
      await storageService.storage.createNote({
        id: "source_route_attribution",
        title: "Imported observatory source",
        type: "source",
        status: "active",
        modes: ["roleplay"],
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        tags: [],
        keywords: [],
        links: [],
        sections: { source: { text: "Imported source material.", updatedAt: "2026-07-17T00:00:00.000Z" } },
        provenance: { kind: "character", sourceId: "character-attribution" },
      });
      await storageService.storage.createNote({
        id: "world_route_attribution",
        title: "Gate memory",
        type: "world",
        status: "active",
        modes: ["roleplay"],
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        tags: [],
        keywords: [],
        links: [{ relation: "extracted_from", target: "source_route_attribution" }],
        sections: { facts: { text: "The gate is sealed.", updatedAt: "2026-07-17T00:00:00.000Z" } },
      });
      const attributionAttemptId = "00000000-0000-4000-8000-000000000121";
      await mkdir(join(ltmStore, "long-term-memory", "events", "runtime-receipts"), { recursive: true });
      await mkdir(join(ltmStore, "long-term-memory", "events", "receipts"), { recursive: true });
      await writeFile(
        longTermMemoryAttemptPath("chat-attribution", join(ltmStore, "long-term-memory")),
        JSON.stringify({
          version: 1,
          chatId: "chat-attribution",
          attemptId: attributionAttemptId,
          at: "2026-07-17T00:00:00.000Z",
          outcome: "completed",
          reason: "ready",
          debugEnabled: true,
          receiptId: attributionAttemptId,
        }),
      );
      await writeFile(
        longTermMemoryInjectionReceiptPath("chat-attribution", join(ltmStore, "long-term-memory")),
        JSON.stringify({
          version: 1,
          chatId: "chat-attribution",
          attemptId: attributionAttemptId,
          dispatchedAt: "2026-07-17T00:00:00.000Z",
          serializedTokenCount: 12,
          chunks: [
            {
              chunkId: "world_route_attribution::facts",
              noteId: "world_route_attribution",
              sectionKey: "facts",
              tokenCount: 12,
            },
          ],
        }),
      );
      const attributedInjection = await app.inject({
        method: "GET",
        url: "/api/long-term-memory/last-injection/chat-attribution",
        headers,
      });
      assert.equal(attributedInjection.statusCode, 200, attributedInjection.body);
      assert.deepEqual(attributedInjection.json().memories, [
        {
          noteId: "world_route_attribution",
          title: "Gate memory",
          tokenCount: 12,
          sectionKey: "facts",
          sourceNoteId: "source_route_attribution",
          sourceTitle: "Imported observatory source",
        },
      ]);
      assert.equal(attributedInjection.json().state, "injected");
      assert.equal(attributedInjection.json().dispatchedAt, "2026-07-17T00:00:00.000Z");
      assert.equal(attributedInjection.json().attempt?.attemptId, attributionAttemptId);
      assert.equal(attributedInjection.json().attempt?.outcome, "completed");
      assert.equal(
        attributedInjection.json().attempt?.confirmed,
        true,
        "a receipt carrying the attempt id must correlate the recall with the confirmed injection",
      );
      // The card's "N available": recall's own scope rule over saved memories (not sources, not archived).
      const availableFixture = (id: string, extra: Record<string, unknown>) =>
        storageService.storage.createNote({
          id,
          title: id,
          type: "world",
          status: "active",
          modes: ["roleplay"],
          scope: { chatId: "chat-b", chatIds: ["chat-b"] },
          tags: [],
          keywords: [],
          links: [],
          sections: { facts: { text: "A fixture memory.", updatedAt: "2026-07-17T00:00:00.000Z" } },
          ...extra,
        });
      const availableIds = [
        "world_available_own",
        "world_available_other_chat",
        "world_available_archived",
        "world_available_resolved",
        "world_available_other_mode",
      ];
      await availableFixture("world_available_own", {});
      await availableFixture("world_available_other_chat", { scope: { chatId: "chat-a", chatIds: ["chat-a"] } });
      await availableFixture("world_available_archived", { status: "archived" });
      await availableFixture("world_available_resolved", { status: "resolved" });
      await availableFixture("world_available_other_mode", { modes: ["game"] });
      await availableFixture("source_available_source", {
        type: "source",
        provenance: { kind: "character", sourceId: "character-attribution" },
      });
      const availableFor = async (chatId: string) =>
        (await app.inject({ method: "GET", url: `/api/long-term-memory/last-injection/${chatId}`, headers })).json()
          .availableCount;
      assert.equal(
        await availableFor("chat-b"),
        1,
        "only this chat's saved memories count; other chats, archived, resolved (by default), other-mode and sources do not",
      );
      // The Engine hands packages a chat's metadata as the text it stores.
      const availableChat = chats.find((chat) => chat.id === "chat-b")! as { metadata: unknown };
      const availableMetadata = availableChat.metadata;
      availableChat.metadata = JSON.stringify({
        ...(availableMetadata as object),
        longTermMemoryIncludeResolved: true,
      });
      assert.equal(await availableFor("chat-b"), 2, "a chat's own choice to recall resolved memories counts them");
      availableChat.metadata = availableMetadata;
      assert.equal(await availableFor("no-such-chat"), undefined, "an unknown chat reports no count");
      await storageService.storage.deleteNotesPermanently(availableIds);
      assert.equal(await availableFor("chat-b"), 0);
      chats.push({
        ...chats[1],
        id: "chat-persona-a-alt",
        name: "Persona A alternate",
        characterIds: ["character-nyra"],
        personaId: "persona-a",
        metadata: {},
      });
      chats[0].metadata.summaryEntries.push(
        {
          id: "summary-cross-scope",
          content: "A cross-scope source keeps its provenance while adding another destination.",
          enabled: true,
        },
        {
          id: "summary-cross-branches",
          content: "An all-branches destination is explicit.",
          enabled: true,
        },
        {
          id: "summary-chat-only-default",
          content: "A grouped chat defaults to chat-only availability.",
          enabled: true,
        },
        {
          id: "summary-cross-conflict-batch",
          content: "A conflicting destination must not stop other source notes.",
          enabled: true,
        },
        {
          id: "summary-cross-extract",
          content: "A cross-scope extraction creates memories in its destination.",
          enabled: true,
        },
        {
          id: "summary-cross-legacy-scope",
          content: "The legacy scope field remains a compatible source and destination.",
          enabled: true,
        },
        {
          id: "summary-cross-legacy-empty-scope",
          content: "An empty legacy scope remains a source-only import.",
          enabled: true,
        },
        {
          id: "summary-persona-write-scope",
          content: "A current-chat import must not inherit the chat persona.",
          enabled: true,
        },
      );
      const personaAChat = chats.find((chat) => chat.id === "chat-persona-a");
      if (personaAChat) {
        personaAChat.metadata = {
          summaryEntries: [
            {
              id: "summary-persona-write-scope",
              content: "A current-chat import must not inherit the chat persona.",
              enabled: true,
            },
          ],
        };
      }
      const sourceScope = { chatId: "chat-a", chatIds: ["chat-a"] };
      const destinationChat = { chatId: "chat-b", chatIds: ["chat-b"] };
      const crossScope = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "chats",
          sourceIds: ["chat-a:summary-cross-scope"],
          sourceScope,
          destinationScope: destinationChat,
          extract: false,
        },
      });
      assert.equal(crossScope.statusCode, 200, crossScope.body);
      assert.deepEqual(crossScope.json().imported[0].note.destinationScope, destinationChat);
      assert.deepEqual(crossScope.json().imported[0].note.scope.chatIds, ["chat-a", "chat-b"]);
      const crossScopeBeforeConflict = await storageService.storage.getNote(crossScope.json().imported[0].note.id);
      const crossScopeConflict = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "chats",
          sourceIds: ["chat-a:summary-cross-scope", "chat-a:summary-cross-conflict-batch"],
          sourceScope,
          destinationScope: { characterIds: ["character-mara"] },
        },
      });
      assert.equal(crossScopeConflict.statusCode, 200, crossScopeConflict.body);
      assert.equal(crossScopeConflict.json().batchStatus, "partial_success");
      assert.deepEqual(
        crossScopeConflict.json().imported.map((item: any) => item.sourceId),
        ["chat-a:summary-cross-conflict-batch"],
      );
      assert.equal(crossScopeConflict.json().writeFailures.length, 1);
      const failure = crossScopeConflict.json().writeFailures[0];
      assert.equal(failure.sourceId, "chat-a:summary-cross-scope");
      assert.equal(failure.title, "Observatory, msgs last messages");
      assert.equal(failure.sourceWriteStatus, "failed");
      assert.equal(failure.extractionStatus, "not_started");
      assert.equal(failure.retryable, false);
      assert.equal(failure.error.code, "ltm_source_destination_conflict");
      assert.match(failure.error.message, /already imported with a different destination/u);
      assert.deepEqual(
        await storageService.storage.getNote(crossScope.json().imported[0].note.id),
        crossScopeBeforeConflict,
      );
      const legacyScopeImport = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "chats",
          sourceIds: ["chat-a:summary-cross-legacy-scope"],
          scope: sourceScope,
          extract: false,
        },
      });
      assert.equal(legacyScopeImport.statusCode, 200, legacyScopeImport.body);
      assert.deepEqual(legacyScopeImport.json().imported[0].note.destinationScope, sourceScope);
      const legacyEmptyScopeImport = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "chats",
          sourceIds: ["chat-a:summary-cross-legacy-empty-scope"],
          chatId: "chat-a",
          scope: {},
          extract: false,
        },
      });
      assert.equal(legacyEmptyScopeImport.statusCode, 200, legacyEmptyScopeImport.body);
      assert.equal(Object.hasOwn(legacyEmptyScopeImport.json().imported[0].note, "destinationScope"), false);
      assert.equal(
        Object.hasOwn(
          await storageService.storage.getNote(legacyEmptyScopeImport.json().imported[0].note.id),
          "destinationScope",
        ),
        false,
      );
      const emptyDestination = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "chats",
          sourceIds: ["chat-a:summary-cross-branches"],
          destinationScope: {},
          extract: false,
        },
      });
      assert.equal(emptyDestination.statusCode, 400, emptyDestination.body);
      assert.equal(emptyDestination.json().code, "ltm_destination_scope_required");
      const allBranches = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "chats",
          sourceIds: ["chat-a:summary-cross-branches"],
          sourceScope,
          destinationScope: {
            groupId: "observatory-branches",
            groupIds: ["observatory-branches"],
            chatIds: ["chat-a", "game-a"],
          },
          extract: false,
        },
      });
      assert.equal(allBranches.statusCode, 200, allBranches.body);
      assert.equal(allBranches.json().imported[0].note.destinationScope.groupId, "observatory-branches");
      const reorderedAllBranches = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "chats",
          sourceIds: ["chat-a:summary-cross-branches"],
          sourceScope,
          destinationScope: {
            groupId: "observatory-branches",
            groupIds: ["observatory-branches"],
            chatIds: ["game-a", "chat-a"],
          },
          extract: false,
        },
      });
      assert.equal(reorderedAllBranches.statusCode, 200, reorderedAllBranches.body);
      assert.equal(reorderedAllBranches.json().writeFailures.length, 0);
      assert.equal(reorderedAllBranches.json().imported[0].sourceWriteStatus, "refreshed");
      assert.equal(
        ltmDraftNoteInputSchema.safeParse({
          id: "source_destination_alias_conflict",
          type: "source",
          modes: ["roleplay"],
          destinationScope: { chatId: "chat-a", chatIds: ["chat-b"] },
          tags: [],
          keywords: [],
          links: [],
          provenance: { kind: "chat_summary", sourceId: "chat-a", entryId: "summary-cross-scope" },
          sections: { source: { text: "Source text", updatedAt: "2026-07-17T00:00:00.000Z" } },
        }).success,
        false,
      );
      const missingDestination = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "chats",
          sourceIds: ["chat-a:summary-cross-extract"],
          sourceScope,
          extract: false,
        },
      });
      assert.equal(missingDestination.statusCode, 400, missingDestination.body);
      assert.equal(missingDestination.json().code, "ltm_destination_scope_required");
      const overflowDestinationScope = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "chats",
          sourceIds: ["chat-a:summary-cross-extract"],
          sourceScope,
          destinationScope: {
            chatIds: Array.from({ length: 101 }, (_, index) => `overflow-destination-${index}`),
          },
          extract: false,
        },
      });
      assert.equal(overflowDestinationScope.statusCode, 400, overflowDestinationScope.body);
      const extractedCrossScope = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "chats",
          sourceIds: ["chat-a:summary-cross-extract"],
          sourceScope,
          destinationScope: destinationChat,
        },
      });
      assert.equal(extractedCrossScope.statusCode, 200, extractedCrossScope.body);
      assert.deepEqual(extractedCrossScope.json().imported[0].draft.scope, destinationChat);
      const crossScopeMutations = extractedCrossScope.json().imported[0].draft.mutations;
      const crossScopeCreateNotes = crossScopeMutations.filter((mutation: any) => mutation.kind === "create_note");
      assert.ok(crossScopeCreateNotes.length > 0);
      assert.ok(
        crossScopeCreateNotes.every(
          (mutation: any) => JSON.stringify(mutation.note.scope) === JSON.stringify(destinationChat),
        ),
      );
      const refreshedCrossScope = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "chats",
          sourceIds: ["chat-a:summary-cross-extract"],
          destinationScope: destinationChat,
          extract: false,
        },
      });
      assert.equal(refreshedCrossScope.statusCode, 200, refreshedCrossScope.body);
      assert.deepEqual(refreshedCrossScope.json().imported[0].note.destinationScope, destinationChat);
      const characterToPersona = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "characters",
          sourceIds: ["character-mara"],
          destinationScope: { personaId: "persona-a" },
          extract: false,
        },
      });
      assert.equal(characterToPersona.statusCode, 200, characterToPersona.body);
      assert.deepEqual(characterToPersona.json().imported[0].note.destinationScope, {
        personaId: "persona-a",
        personaIds: ["persona-a"],
      });
      assert.deepEqual(characterToPersona.json().imported[0].note.scope.personaIds, ["persona-a"]);
      await storageService.storage.createNote({
        id: "source_persona_reextract",
        title: "Persona re-extraction fixture",
        type: "source",
        status: "active",
        modes: ["roleplay"],
        scope: {
          chatId: "chat-persona-a",
          chatIds: ["chat-persona-a"],
          personaId: "persona-a",
        },
        tags: ["source_summary"],
        keywords: [],
        links: [],
        provenance: {
          kind: "chat_summary",
          sourceId: "chat-persona-a",
          entryId: "persona-reextract",
        },
        sections: {
          source: {
            text: "This re-extraction must stay in the current chat.",
            updatedAt: "2026-07-17T00:00:00.000Z",
          },
        },
      });
      const implicitPersonaReextract = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes/source_persona_reextract/extract",
        headers,
        payload: {},
      });
      assert.equal(implicitPersonaReextract.statusCode, 200, implicitPersonaReextract.body);
      assert.deepEqual(implicitPersonaReextract.json().draft.scope, {
        chatId: "chat-persona-a",
        chatIds: ["chat-persona-a"],
      });
      const implicitPersonaImport = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: {
          source: "chats",
          sourceIds: ["chat-persona-a:summary-persona-write-scope"],
          chatId: "chat-persona-a",
        },
      });
      assert.equal(implicitPersonaImport.statusCode, 200, implicitPersonaImport.body);
      const implicitPersonaResult = implicitPersonaImport.json().imported[0];
      assert.deepEqual(implicitPersonaResult.note.destinationScope, {
        chatId: "chat-persona-a",
        chatIds: ["chat-persona-a"],
      });
      assert.deepEqual(implicitPersonaResult.note.scope, {
        chatId: "chat-persona-a",
        chatIds: ["chat-persona-a"],
      });
      assert.deepEqual((await storageService.storage.getNote(implicitPersonaResult.note.id))?.scope, {
        chatId: "chat-persona-a",
        chatIds: ["chat-persona-a"],
      });
      assert.deepEqual(implicitPersonaResult.draft.scope, {
        chatId: "chat-persona-a",
        chatIds: ["chat-persona-a"],
      });
      const groupedChatImport = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/import/source-notes",
        headers,
        payload: { source: "chats", sourceIds: ["chat-a:summary-chat-only-default"], chatId: "chat-a" },
      });
      assert.equal(groupedChatImport.statusCode, 200, groupedChatImport.body);
      assert.equal(groupedChatImport.json().imported.length, 1, groupedChatImport.body);
      const groupedChatResult = groupedChatImport.json().imported[0];
      const groupedChatScope = { chatId: "chat-a", chatIds: ["chat-a"] };
      assert.deepEqual(groupedChatResult.note.destinationScope, groupedChatScope);
      assert.deepEqual(groupedChatResult.draft.scope, groupedChatScope);
      const groupedCreateNotes = groupedChatResult.draft.mutations.filter(
        (mutation: any) => mutation.kind === "create_note",
      );
      assert.ok(groupedCreateNotes.length > 0, groupedChatImport.body);
      for (const mutation of groupedCreateNotes) assert.deepEqual(mutation.note.scope, groupedChatScope);
      const implicitPersonaCreateNotes = implicitPersonaResult.draft.mutations.filter(
        (mutation: any) => mutation.kind === "create_note",
      );
      assert.ok(implicitPersonaCreateNotes.length > 0);
      assert.ok(
        implicitPersonaCreateNotes.every(
          (mutation: any) =>
            JSON.stringify(mutation.note.scope) ===
            JSON.stringify({ chatId: "chat-persona-a", chatIds: ["chat-persona-a"] }),
        ),
      );
      // Issue #2495: a memory a read dropped counts in the Review count, and the kept memories still apply.
      // Runs last because it adds notes and rejected suggestions to the shared vault.
      {
        const { processLongTermMemorySourceBatch } =
          await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/extraction/source-processing.ts");
        const { ltmRejectedSuggestionsPath } =
          await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/persistence/paths.ts");
        const readWithDrop = async (name: string, droppedText: string, applyLowRisk: boolean) => {
          const note = await storageService.storage.createNote({
            id: `source_dropped_count_${name}`,
            title: `Dropped count ${name}`,
            type: "source",
            status: "active",
            modes: ["roleplay"],
            scope: { chatId: `chat-dropped-${name}`, chatIds: [`chat-dropped-${name}`] },
            tags: ["source_summary"],
            keywords: [],
            links: [],
            provenance: { kind: "chat_summary", sourceId: `chat-dropped-${name}`, entryId: `summary-dropped-${name}` },
            sections: { source: { text: "Nadia gave Damo the closing slot.", updatedAt: "2026-07-17T00:00:00.000Z" } },
          });
          const unit = {
            bucket: "timeline_event",
            subjectId: `closing_slot_${name}`,
            sectionKey: "event",
            text: "Nadia gave Damo the closing slot.",
            claimKind: "change",
            importance: "major",
            evidence: [`source_note:${note.id}`],
            confidence: 0.95,
            salience: 0.9,
            status: "active",
            links: [{ target: note.id, relation: "extracted_from" }],
          };
          // A subject ID with nothing to normalize is invalid_evidence_unit_format; placeholder text is not a memory.
          const droppedUnit =
            droppedText === "None."
              ? { ...unit, subjectId: `nothing_new_${name}`, text: droppedText }
              : { ...unit, subjectId: "???", text: droppedText };
          const [result] = await processLongTermMemorySourceBatch({
            languageModel: {
              chatComplete: async () => ({
                content: JSON.stringify({ summary: "One event.", units: [unit, droppedUnit] }),
                finishReason: "stop",
              }),
            } as any,
            operationId: `10000000-0000-4000-8000-0000000024${applyLowRisk ? "95" : "96"}`,
            applyLowRisk,
            chatId: `chat-dropped-${name}`,
            items: [{ sourceId: note.id, title: note.title!, note, created: false, extractionMode: "roleplay" }],
            signal: new AbortController().signal,
            concurrency: 1,
            root: storageService.root,
          });
          return result!;
        };
        const get = async (url: string) => {
          const response = await app.inject({ method: "GET", url: `/api/long-term-memory/${url}`, headers });
          assert.equal(response.statusCode, 200, response.body);
          return response.json();
        };
        const countFor = (name: string) => get(`drafts/pending-count?chatId=chat-dropped-${name}`);
        const droppedCodes = async (name: string) =>
          (await get(`rejected-suggestions?sourceNoteId=source_dropped_count_${name}`)).suggestions.map(
            (item: any) => item.candidate.validatorCode,
          );

        const applied = await readWithDrop("applied", "Willow booked the van.", true);
        assert.equal(applied.draft?.status, "auto_applied", JSON.stringify(applied));
        assert.equal(applied.appliedMutationIds!.length > 0, true, "the kept memory still applies");
        assert.deepEqual(await droppedCodes("applied"), ["invalid_evidence_unit_format"]);
        assert.deepEqual(await countFor("applied"), { count: 1, mutations: 1, drafts: 0 });

        const placeholder = await readWithDrop("placeholder", "None.", true);
        assert.equal(placeholder.draft?.status, "auto_applied", JSON.stringify(placeholder));
        assert.deepEqual(await droppedCodes("placeholder"), ["placeholder_text"]);
        assert.deepEqual(await countFor("placeholder"), { count: 0, mutations: 0, drafts: 0 });

        // A source with a pending draft and a dropped memory is one source, with both memories waiting.
        const pending = await readWithDrop("pending", "Willow booked the van.", false);
        assert.equal(pending.draft?.status, "pending", JSON.stringify(pending));
        assert.deepEqual(await countFor("pending"), {
          count: 1,
          mutations: pending.draft!.mutations.length + 1,
          drafts: 1,
        });

        // An unreadable rejected-suggestion list must not hide the drafts that are waiting.
        await writeFile(ltmRejectedSuggestionsPath(storageService.root), "{}");
        assert.deepEqual(await countFor("pending"), {
          count: 1,
          mutations: pending.draft!.mutations.length,
          drafts: 1,
        });
      }
      await cleanup();
      cleanup = undefined;
      assert.equal(
        (
          await app.inject({
            method: "GET",
            url: "/api/long-term-memory/settings",
            headers,
          })
        ).statusCode,
        404,
      );
    }
  } catch (error) {
    scenarioError = error;
  } finally {
    let cleanupError: unknown;
    try {
      releaseRuntimeOverride?.();
    } catch (error) {
      cleanupError = error;
    }
    try {
      await cleanup?.();
    } catch (error) {
      cleanupError ??= error;
    }
    try {
      await app.close();
    } catch (error) {
      cleanupError ??= error;
    }
    process.chdir(testCwd);
    try {
      await rm(dataDir, { recursive: true, force: true });
    } catch (error) {
      cleanupError ??= error;
    }
    if (previousSecret === undefined) delete process.env.ADMIN_SECRET;
    else process.env.ADMIN_SECRET = previousSecret;
    if (previousRequireSecret === undefined) delete process.env.MARINARA_REQUIRE_ADMIN_SECRET_ON_LOOPBACK;
    else process.env.MARINARA_REQUIRE_ADMIN_SECRET_ON_LOOPBACK = previousRequireSecret;
    if (scenarioError) throw scenarioError;
    if (cleanupError) throw cleanupError;
  }
  process.stdout.write(
    "Long-Term Memory routes regression: permissions, malformed drafts, model/debug forwarding, chat draft visibility, client errors, extraction, cleanup ok\n",
  );
}

export function runRouteScenario(routeScenario: RouteScenario) {
  return runRegressionToCompletion(`long-term-memory-routes-${routeScenario}`, () => main(routeScenario));
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
export const completion = isDirectRun ? runRouteScenario("all") : Promise.resolve();
void completion.catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
